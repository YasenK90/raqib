'use strict';

require('dotenv').config();

const path = require('path');
const fs = require('fs');
const cron = require('node-cron');
const nodemailer = require('nodemailer');
const { supabaseAdmin } = require('../config/supabase');
const { getBrowser } = require('../worker/puppeteer');
const { logger } = require('../config/logger');
const { t } = require('../i18n');
const { scoreForDomain } = require('../lib/integrityScore');

// Same mappings the incident email carries — one vocabulary, one more renderer.
const TYPE_KEYS = {
    downtime: 'alerts.type.downtime',
    defacement: 'alerts.type.defacement',
    ssl_expiry: 'alerts.type.sslExpiry',
    ssl_warning: 'alerts.type.sslWarning',
    dns_change: 'alerts.type.dnsChange',
    domain_expiry: 'alerts.type.domainExpiry',
    whois_change: 'alerts.type.whoisChange',
    vulnerable_stack: 'alerts.type.vulnerableStack',
};
const SEVERITY_KEYS = {
    critical: 'alerts.severity.critical',
    high: 'alerts.severity.high',
    medium: 'alerts.severity.medium',
    low: 'alerts.severity.low',
};

const log = logger.child({ component: 'reports' });

// ── Configuration ───────────────────────────────────────────────────────────
const REPORT_CRON = process.env.REPORT_CRON || '0 9 * * 1';   // Monday 9 AM

// SMTP transporter
const transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: parseInt(process.env.SMTP_PORT, 10) || 587,
    secure: false,    // true for 465, false for other ports
    // Same contract as incidentEmail: timeouts, so the weekly cron cannot hang
    // on a socket that never answers.
    connectionTimeout: parseInt(process.env.SMTP_CONNECTION_TIMEOUT_MS, 10) || 10000,
    greetingTimeout: parseInt(process.env.SMTP_GREETING_TIMEOUT_MS, 10) || 10000,
    socketTimeout: parseInt(process.env.SMTP_SOCKET_TIMEOUT_MS, 10) || 20000,
    auth: {
        user: process.env.SMTP_USER,
        pass: process.env.SMTP_PASS
    }
});

// ============================================================================
// PDF GENERATION — HTML rendered by Chromium
// ----------------------------------------------------------------------------
// This report used to be deliberately English-only, and the reason is on
// record: PDFKit's built-in Helvetica silently drops Arabic (no error, a blank
// where the text should be), and fixing it under PDFKit needs three things at
// once — an embeddable Arabic face, glyph shaping, and bidi reordering.
//
// None of that is needed here. Chromium shapes and reorders Arabic natively,
// so "rendering in the right language" is `dir="rtl"` plus translated labels,
// and the fonts in ../fonts (Inter for Latin, IBM Plex Sans Arabic for the
// Arabic block — the same pairing the web app ships) are inlined as base64
// data: URIs. The HTML is fully self-contained: no external request, so a
// report generator cannot leak anything about the workspace it renders for.
//
// The worker image already runs Chromium for screenshots; the API image
// installs it too (see the Dockerfile), so this costs no new dependency —
// pdfkit is gone from the tree.
// ============================================================================

const FONTS_DIR = path.join(__dirname, '..', '..', 'fonts');
const FONT_FILES = [
    { file: 'inter-latin-400-normal.woff2', family: 'Report Sans', weight: '400' },
    { file: 'inter-latin-600-normal.woff2', family: 'Report Sans', weight: '600' },
    { file: 'ibm-plex-sans-arabic-arabic-400-normal.woff2', family: 'Report Arabic', weight: '400' },
    { file: 'ibm-plex-sans-arabic-arabic-600-normal.woff2', family: 'Report Arabic', weight: '600' },
];

/** Inline the report fonts as data: URIs — read once, reused across weeks. */
const FONT_FACES = (() => {
    try {
        return FONT_FILES.map(({ file, family, weight }) => {
            const data = fs.readFileSync(path.join(FONTS_DIR, file)).toString('base64');
            return `@font-face { font-family: '${family}'; font-weight: ${weight}; src: url(data:font/woff2;base64,${data}) format('woff2'); }`;
        }).join('\n');
    } catch (err) {
        // A missing font must not kill the cron: Chromium falls back to its
        // bundled fonts, which still render English (Arabic would degrade).
        log.warn({ err }, 'Report fonts unavailable — using Chromium fallbacks');
        return '';
    }
})();

/** Dubai-time timestamp in the report's language, Latin digits both ways. */
function dubaiTimestamp(locale, opts) {
    return new Date().toLocaleString(
        locale === 'ar' ? 'ar-AE-u-ca-gregory-nu-latn' : 'en-AE',
        { timeZone: 'Asia/Dubai', ...opts }
    );
}

const fmtDate = (locale) => (d) => new Date(d).toLocaleDateString(
    locale === 'ar' ? 'ar-AE-u-ca-gregory-nu-latn' : 'en-AE',
    { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'Asia/Dubai' }
);

function labelFor(map, type, locale, fallback) {
    return map[type] ? t(map[type], locale) : fallback;
}

/**
 * Build the self-contained report HTML.
 *
 * @param {Object} args
 * @param {Object} args.workspace — { name, locale }
 * @param {Object[]} args.domains — domain records with nested incidents
 * @param {Date} args.startDate
 * @param {Date} args.endDate
 * @returns {string}
 */
function buildReportHtml({ workspace, domains, startDate, endDate, preparedFor = null }) {
    const locale = workspace.locale === 'ar' ? 'ar' : 'en';
    const rtl = locale === 'ar';
    const dir = rtl ? 'rtl' : 'ltr';
    const tr = (key, params) => t(key, locale, params);
    const formatDate = fmtDate(locale);

    const allIncidents = domains.flatMap(d => d.incidents || []);
    const totalIncidents = allIncidents.length;
    // Per-domain Integrity Score (the same pure function the app and API use).
    const scores = domains.map(d => scoreForDomain(d, d.incidents || []).score);
    const avgIntegrity = scores.length > 0
        ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length)
        : 100;
    const criticalIncidents = allIncidents.filter(i => i.severity === 'critical').length;
    const healthyDomains = domains.filter(d => d.last_status === 'healthy').length;
    const uptimePercent = domains.length > 0
        ? ((healthyDomains / domains.length) * 100).toFixed(1)
        : '100.0';

    const escapeHtml = (s) => String(s)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');

    const statusText = {
        healthy: 'healthy', down: 'down', defaced: 'defaced', ssl_warning: 'ssl warning'
    };

    const domainRows = domains.map((domain) => {
        const incidents = domain.incidents || [];
        const status = domain.last_status || 'unknown';
        const statusClass = status === 'healthy' ? 'ok' : (status === 'defaced' || status === 'down') ? 'bad' : 'warn';

        const incidentLines = incidents.length > 0
            ? incidents.slice(0, 5).map((i) => {
                const when = new Date(i.created_at).toLocaleString(
                    locale === 'ar' ? 'ar-AE-u-ca-gregory-nu-latn' : 'en-AE',
                    { timeZone: 'Asia/Dubai' }
                );
                const type = labelFor(TYPE_KEYS, i.type, locale, i.type.replace(/_/g, ' '));
                const severity = labelFor(SEVERITY_KEYS, i.severity, locale, i.severity);
                return `<li><span class="inc-type">${escapeHtml(type)}</span> (${escapeHtml(severity)}) — <bdo dir="ltr">${escapeHtml(when)}</bdo></li>`;
            }).join('')
            + (incidents.length > 5
                ? `<li class="more">${escapeHtml(tr('alerts.pdf.andMore', { n: incidents.length - 5 }))}</li>`
                : '')
            : `<li class="none">${escapeHtml(tr('alerts.pdf.noIncidents'))}</li>`;

        // Stack security: the fingerprinted software + any open vulnerable-
        // stack incidents (KEV). The profile is already on the domain row.
        const stack = domain.stack_baseline;
        const stackCves = incidents.filter(i => i.type === 'vulnerable_stack' && i.status !== 'resolved');
        const stackLines = stackCves.map((i) => {
            const cve = escapeHtml(i.details?.cve_id || '');
            const product = escapeHtml(String(i.details?.product || ''));
            const kev = `<span class="inc-type">${escapeHtml(tr('alerts.pdf.kevFlag'))}</span>`;
            return `<li><bdo dir="ltr">${cve}</bdo> — <bdo dir="ltr">${product}</bdo> ${kev}</li>`;
        }).join('')
            || (stack
                ? `<li class="none">${escapeHtml(tr('alerts.pdf.stackClean'))}</li>`
                : `<li class="none">${escapeHtml(tr('alerts.pdf.stackNoProfile'))}</li>`);
        const stackSummary = stack
            ? [stack.cms, stack.cmsVersion].filter(Boolean).join(' ') || escapeHtml(tr('alerts.pdf.stackUnknown'))
            : '';

        return `
      <section class="domain">
        <div class="domain-head">
          <bdo dir="ltr" class="domain-url">${escapeHtml(domain.url)}</bdo>
          <span class="integrity" title="Integrity score">${scoreForDomain(domain, domain.incidents || []).score}</span>
          <span class="status ${statusClass}">${escapeHtml(statusText[status] || status)}</span>
        </div>
        <ul>${incidentLines}</ul>
        ${stack ? `<p class="stack-line"><span class="k">${escapeHtml(tr('alerts.pdf.stackLabel'))}</span> <bdo dir="ltr">${escapeHtml(stackSummary)}</bdo></p>
        <ul class="stack-cves">${stackLines}</ul>` : ''}
      </section>`;
    }).join('');

    return `<!DOCTYPE html>
<html lang="${locale}" dir="${dir}">
<head>
<meta charset="utf-8">
<style>
${FONT_FACES}
:root { --ink: ${rtl ? '#14283A' : '#1a1a2e'}; --paper: #ffffff; --line: #e2e8f0; --muted: #64748b; --gold: #b98331; }
* { box-sizing: border-box; }
body {
  margin: 0; padding: 28px 36px; color: var(--ink); background: var(--paper);
  font-family: 'Report Sans', 'Report Arabic', 'Segoe UI', Arial, sans-serif;
  font-size: 12px; line-height: 1.55;
}
header { text-align: center; border-bottom: 2px solid var(--gold); padding-bottom: 14px; margin-bottom: 20px; }
h1 { font-size: 22px; margin: 0 0 2px; font-weight: 600; }
h2 { font-size: 14px; margin: 0 0 2px; font-weight: 600; color: var(--gold); }
.period { color: var(--muted); font-size: 11px; }
.prepared { margin-top: 6px; font-size: 12px; font-weight: 600; color: var(--gold); }
.summary { display: flex; gap: 12px; margin-bottom: 22px; }
.stat { flex: 1; border: 1px solid var(--line); border-radius: 6px; padding: 10px 12px; }
.stat .k { color: var(--muted); font-size: 10px; display: block; }
.stat .v { font-size: 16px; font-weight: 600; }
h3 { font-size: 13px; margin: 0 0 10px; font-weight: 600; border-bottom: 1px solid var(--line); padding-bottom: 6px; }
.domain { margin-bottom: 14px; page-break-inside: avoid; }
.domain-head { display: flex; justify-content: space-between; align-items: baseline; gap: 10px; }
.domain-url { font-weight: 600; font-size: 12px; unicode-bidi: isolate; }
.status { font-size: 10px; font-weight: 600; text-transform: uppercase; letter-spacing: .06em; }
.integrity { font-family: 'Report Sans', 'Report Arabic', Arial, sans-serif; font-size: 11px; font-weight: 600; color: var(--gold); margin-inline-start: 8px; }
.status.ok { color: #047857; } .status.bad { color: #c2410c; } .status.warn { color: #b45309; }
.domain ul { margin: 6px 0 0; padding-inline-start: 18px; color: var(--muted); font-size: 11px; }
    .domain .stack-line { margin: 8px 0 2px; font-size: 11px; color: var(--muted); }
    .domain ul.stack-cves { list-style: none; margin: 2px 0 0; padding-inline-start: 0; }
    .domain .stack-cves .inc-type { color: #b91c1c; }
.domain li { margin-bottom: 2px; } .domain li.none { color: #047857; } .domain li.more { font-style: italic; }
.inc-type { color: var(--ink); font-weight: 600; }
footer { margin-top: 26px; text-align: center; color: #94a3b8; font-size: 9px; border-top: 1px solid var(--line); padding-top: 10px; }
</style>
</head>
<body>
  <header>
    <h1>${escapeHtml(workspace.name)}</h1>
    <h2>${escapeHtml(tr('alerts.pdf.title'))}</h2>
    <div class="period"><bdo dir="ltr">${escapeHtml(formatDate(startDate))} — ${escapeHtml(formatDate(endDate))}</bdo></div>
    ${preparedFor ? `<div class="prepared">${escapeHtml(tr('alerts.pdf.preparedFor', { name: preparedFor }))}</div>` : ''}
  </header>

  <div class="summary">
    <div class="stat"><span class="k">${escapeHtml(tr('alerts.pdf.domainsMonitored'))}</span><span class="v">${domains.length}</span></div>
    <div class="stat"><span class="k">${escapeHtml(tr('alerts.pdf.overallUptime'))}</span><span class="v">${uptimePercent}%</span></div>
    <div class="stat"><span class="k">${escapeHtml(tr('alerts.pdf.totalIncidents'))}</span><span class="v">${totalIncidents}</span></div>
    <div class="stat"><span class="k">${escapeHtml(tr('alerts.pdf.criticalAlerts'))}</span><span class="v">${criticalIncidents}</span></div>
    <div class="stat"><span class="k">${escapeHtml(tr('alerts.pdf.integrity'))}</span><span class="v">${avgIntegrity}</span></div>
  </div>

  <h3>${escapeHtml(tr('alerts.pdf.domainStatus'))}</h3>
  ${domainRows}

  <footer>${escapeHtml(tr('alerts.pdf.generatedAt', { when: dubaiTimestamp(locale) }))}</footer>
</body>
</html>`;
}

/**
 * Render the report HTML to PDF with the shared Chromium instance.
 *
 * @param {string} html — self-contained report HTML (fonts inlined)
 * @returns {Promise<Buffer>}
 */
async function htmlToPdf(html) {
    const browser = await getBrowser();
    const page = await browser.newPage();
    try {
        await page.setContent(html, { waitUntil: 'load' });
        return await page.pdf({
            format: 'A4',
            printBackground: true,
            margin: { top: '12mm', bottom: '12mm', left: '10mm', right: '10mm' }
        });
    } finally {
        try { await page.close(); } catch { /* already closed */ }
    }
}

/**
 * Generate a white-labeled weekly PDF report for a workspace, in the
 * workspace's notification language (see the design note above).
 *
 * @param {Object} workspace — Workspace record
 * @param {Object[]} domains — Array of domain records with incidents
 * @param {Date} startDate — Report period start
 * @param {Date} endDate — Report period end
 * @returns {Promise<Buffer>} PDF as a buffer
 */
async function generateReport(workspace, domains, startDate, endDate, preparedFor = null) {
    const html = buildReportHtml({ workspace, domains, startDate, endDate, preparedFor });
    return htmlToPdf(html);
}

// ============================================================================
// EMAIL DELIVERY
// ============================================================================

/**
 * Send the PDF report via email to the workspace.
 *
 * @param {Object} workspace — Workspace record with email
 * @param {Buffer} pdfBuffer — Generated PDF
 * @param {Date} startDate
 * @param {Date} endDate
 */
async function sendReport(workspace, pdfBuffer, startDate, endDate, cover = null) {
    const formatDate = (d) => new Date(d).toLocaleDateString('en-AE', {
        year: 'numeric', month: 'short', day: 'numeric'
    });

    // `cover` carries a localized subject/heading/body (client reports render in
    // the workspace's language like every other alert). Absent = the weekly
    // report's own English cover.
    const subject = cover?.subject || `Weekly Monitoring Report — ${formatDate(startDate)} to ${formatDate(endDate)}`;
    const heading = cover?.heading || 'Weekly Monitoring Report';
    const body = cover?.body || `Please find attached your weekly monitoring report covering <strong>${formatDate(startDate)}</strong> to <strong>${formatDate(endDate)}</strong>.`;

    const mailOptions = {
        from: process.env.SMTP_FROM || process.env.SMTP_USER,
        to: workspace.email,
        subject,
        html: `
            <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
                <h2 style="color: #1a1a2e;">${heading}</h2>
                <p>Hi ${workspace.name},</p>
                <p>${body}</p>
                <p>This report includes uptime statistics, security alerts, and domain health
                   summaries for all your monitored websites.</p>
                <hr style="border: 1px solid #eee; margin: 20px 0;">
                <p style="color: #999; font-size: 12px;">
                    This is an automated report. Do not reply to this email.
                </p>
            </div>
        `,
        attachments: [
            {
                filename: `monitoring-report-${formatDate(startDate)}.pdf`,
                content: pdfBuffer,
                contentType: 'application/pdf'
            }
        ]
    };

    await transporter.sendMail(mailOptions);
    log.info({ to: workspace.email }, 'Report sent');
}

// ============================================================================
// WEEKLY REPORT CRON JOB
// ============================================================================

async function generateWeeklyReports() {
    log.info('Weekly report generation started');

    const endDate = new Date();
    const startDate = new Date(endDate);
    startDate.setDate(startDate.getDate() - 7);

    try {
        // Fetch all active workspaces
        const { data: workspaces, error: wsErr } = await supabaseAdmin
            .from('workspaces')
            .select('id, name, email, logo_url, locale')
            .in('subscription_status', ['active', 'trialing']);

        if (wsErr || !workspaces) {
            log.error({ err: wsErr }, 'Failed to fetch workspaces');
            return;
        }

        for (const workspace of workspaces) {
            try {
                // Fetch workspace's domains with recent incidents
                const { data: domains, error: domainErr } = await supabaseAdmin
                    .from('domains')
                    .select(`
            id, url, last_status, last_checked_at, stack_baseline,
                        id, url, last_status, is_active, last_checked_at,
                        ssl_expiry_at, dns_baseline, whois_baseline,
                        incidents:incident_logs (
                            id, type, severity, details, created_at
                        )
                    `)
                    .eq('workspace_id', workspace.id)
                    .gte('incident_logs.created_at', startDate.toISOString())
                    .order('url');

                if (domainErr) {
                    log.error({ err: domainErr, workspace: workspace.name }, 'Failed to fetch domains');
                    continue;
                }

                if (!domains || domains.length === 0) {
                    log.debug({ workspace: workspace.name }, 'No domains, skipping');
                    continue;
                }

                // Generate & send report
                const pdfBuffer = await generateReport(workspace, domains, startDate, endDate);
                await sendReport(workspace, pdfBuffer, startDate, endDate);
            } catch (err) {
                log.error({ err, workspace: workspace.name }, 'Error generating report');
            }
        }
    } catch (err) {
        log.error({ err }, 'Weekly report error');
    }

    log.info('Weekly report generation complete');
}

// ── Cron Scheduler ──────────────────────────────────────────────────────────
function startReportCron() {
    log.info({ cron: REPORT_CRON }, 'Starting weekly report cron');

    cron.schedule(REPORT_CRON, generateWeeklyReports, {
        timezone: 'Asia/Dubai'
    });
}

// Run if executed directly
if (require.main === module) {
    generateWeeklyReports();
}

module.exports = { startReportCron, generateWeeklyReports, generateReport, buildReportHtml };
