'use strict';

const nodemailer = require('nodemailer');
const { supabaseAdmin } = require('../config/supabase');
const { logger } = require('../config/logger');
const { t, DEFAULT_LOCALE } = require('../i18n');

const log = logger.child({ component: 'incident-email' });

// ── SMTP transporter (same config as pdfReport.js) ──────────────────────────
const transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: parseInt(process.env.SMTP_PORT, 10) || 587,
    secure: false,
    // A wedged SMTP server must cost a send attempt, not stall the dispatch
    // loop that runs on the worker's event loop.
    connectionTimeout: parseInt(process.env.SMTP_CONNECTION_TIMEOUT_MS, 10) || 10000,
    greetingTimeout: parseInt(process.env.SMTP_GREETING_TIMEOUT_MS, 10) || 10000,
    socketTimeout: parseInt(process.env.SMTP_SOCKET_TIMEOUT_MS, 10) || 20000,
    auth: {
        user: process.env.SMTP_USER,
        pass: process.env.SMTP_PASS
    }
});

const FRONTEND_URL = process.env.FRONTEND_URL || 'http://localhost:5173';
const SMTP_FROM = process.env.SMTP_FROM || process.env.SMTP_USER;

// Incident type → catalog key. The DB stores these snake_case values; keeping the
// mapping explicit means an unknown type degrades to the raw value rather than
// rendering a missing-key placeholder to a customer.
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

const SEVERITY_COLORS = {
    critical: '#ef4444',
    high: '#f97316',
    medium: '#eab308',
    low: '#3b82f6',
};

// ============================================================================
// SEND INCIDENT EMAIL
// ============================================================================

/**
 * Send a real-time incident alert email to the workspace owner.
 *
 * Rendered in `workspace.locale`, NOT the locale of whoever triggered the check:
 * this goes to the workspace's shared address, which has one language. That is
 * the contract the Settings page's "notification language" control describes.
 *
 * @param {Object} workspace  — { id, name, email, locale }
 * @param {Object} domain     — { domainId, url }
 * @param {Object} incident   — { type, severity, details, screenshot_url }
 */
/**
 * @param {Object} workspace  — { id, name, email, locale }
 * @param {Object} domain     — { domainId, url }
 * @param {Object} incident   — { type, severity, details }
 * @param {{ unsubscribeUrl?: string }} [opts] — per-recipient footer link;
 *   status-page subscriber copies carry it, workspace copies don't
 */
/**
 * A minimal plain-text alternative part. HTML-only mail scores worse with
 * spam filters and is unreadable in text-only clients.
 */
function buildPlainText(subject, detailLine, domainUrl, timestamp) {
    const lines = [subject];
    if (detailLine) lines.push(detailLine);
    lines.push(`${domainUrl} — ${timestamp}`);
    return lines.join('\n');
}

async function sendIncidentEmail(workspace, domain, incident, opts = {}) {
    if (!workspace.email) {
        log.warn({ workspaceId: workspace.id }, 'No email on workspace, skipping incident email');
        return;
    }

    const locale = workspace.locale || DEFAULT_LOCALE;
    const rtl = locale === 'ar';
    const tr = (key, params) => t(key, locale, params);

    const typeLabel = TYPE_KEYS[incident.type]
        ? tr(TYPE_KEYS[incident.type])
        : incident.type.replace(/_/g, ' ');
    const severityLabel = SEVERITY_KEYS[incident.severity]
        ? tr(SEVERITY_KEYS[incident.severity])
        : incident.severity;
    const severityColor = SEVERITY_COLORS[incident.severity] || '#64748b';
    // Gregorian calendar in Dubai time for both locales: operators correlate
    // these against server logs and vendor dashboards, so a Hijri date would
    // make the alert harder to line up, not easier.
    const timestamp = new Date().toLocaleString(rtl ? 'ar-AE-u-ca-gregory-nu-latn' : 'en-AE', {
        timeZone: 'Asia/Dubai'
    });
    const dashboardUrl = `${FRONTEND_URL}/domains/${domain.domainId}`;

    // An escalation re-send carries its level in details — the operator must
    // be able to tell a first alert from a third one at a glance.
    const escalationNote = incident.details?.escalation_level > 0
        ? tr('alerts.email.escalation', { level: incident.details.escalation_level })
        : '';

    // Build detail line based on incident type
    let detailLine = '';
    if (incident.type === 'defacement' && incident.details?.variance != null) {
        detailLine = tr('alerts.detail.variance', { value: incident.details.variance.toFixed(1) });
    } else if (incident.type === 'downtime') {
        detailLine = tr('alerts.detail.statusCode', {
            code: incident.details?.status_code || tr('alerts.detail.timeout')
        });
    } else if (incident.details?.message) {
        detailLine = incident.details.message;
    }

    // dir on <html> plus per-cell text-align: email clients are inconsistent
    // about inheriting direction into table cells, so state it in both places.
    const dir = rtl ? 'rtl' : 'ltr';
    const align = rtl ? 'right' : 'left';

    const html = `
<!DOCTYPE html>
<html lang="${locale}" dir="${dir}">
<head><meta charset="utf-8"></head>
<body style="margin:0;padding:0;background:#f8fafc;font-family:'Segoe UI',Arial,sans-serif;" dir="${dir}">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#f8fafc;padding:32px 0;">
    <tr><td align="center">
      <table width="560" cellpadding="0" cellspacing="0" dir="${dir}" style="background:#ffffff;border-radius:12px;border:1px solid #e2e8f0;overflow:hidden;">

        <!-- Header -->
        <tr>
          <td align="${align}" style="background:${severityColor};padding:20px 32px;">
            <span style="color:#ffffff;font-size:13px;font-weight:600;letter-spacing:${rtl ? 'normal' : '0.05em'};">
              ${severityLabel} — ${typeLabel}
            </span>
          </td>
        </tr>

        <!-- Body -->
        <tr>
          <td align="${align}" style="padding:32px;">
            <h2 style="margin:0 0 8px;font-size:18px;color:#0f172a;">${tr('alerts.email.heading')}</h2>
            <p style="margin:0 0 24px;color:#64748b;font-size:14px;">
              ${tr('alerts.email.intro')}
            </p>
            ${escalationNote ? `
            <p style="margin:0 0 24px;padding:10px 14px;background:#fef2f2;border:1px solid #fecaca;border-radius:8px;color:#b91c1c;font-size:13px;font-weight:600;">
              ⚠ ${escalationNote}
            </p>` : ''}

            <table width="100%" cellpadding="0" cellspacing="0" dir="${dir}" style="margin-bottom:24px;">
              <tr>
                <td align="${align}" style="padding:10px 0;border-bottom:1px solid #f1f5f9;">
                  <span style="color:#94a3b8;font-size:12px;">${tr('alerts.email.label.domain')}</span><br>
                  <span dir="ltr" style="color:#0f172a;font-size:14px;font-weight:600;unicode-bidi:isolate;">${domain.url}</span>
                </td>
              </tr>
              <tr>
                <td align="${align}" style="padding:10px 0;border-bottom:1px solid #f1f5f9;">
                  <span style="color:#94a3b8;font-size:12px;">${tr('alerts.email.label.type')}</span><br>
                  <span style="color:#0f172a;font-size:14px;">${typeLabel}</span>
                </td>
              </tr>
              <tr>
                <td align="${align}" style="padding:10px 0;border-bottom:1px solid #f1f5f9;">
                  <span style="color:#94a3b8;font-size:12px;">${tr('alerts.email.label.severity')}</span><br>
                  <span style="color:${severityColor};font-size:14px;font-weight:600;">${severityLabel}</span>
                </td>
              </tr>
              ${detailLine ? `
              <tr>
                <td align="${align}" style="padding:10px 0;border-bottom:1px solid #f1f5f9;">
                  <span style="color:#94a3b8;font-size:12px;">${tr('alerts.email.label.details')}</span><br>
                  <span style="color:#0f172a;font-size:14px;">${detailLine}</span>
                </td>
              </tr>` : ''}
              <tr>
                <td align="${align}" style="padding:10px 0;border-bottom:1px solid #f1f5f9;">
                  <span style="color:#94a3b8;font-size:12px;">${tr('alerts.email.label.detectedAt')}</span><br>
                  <span dir="ltr" style="color:#0f172a;font-size:14px;unicode-bidi:isolate;">${timestamp}</span>
                </td>
              </tr>
            </table>

            ${incident.screenshot_url ? `
            <p style="margin:0 0 8px;color:#94a3b8;font-size:12px;">${tr('alerts.email.label.screenshot')}</p>
            <a href="${incident.screenshot_url}" target="_blank" style="display:block;margin-bottom:24px;">
              <img src="${incident.screenshot_url}" alt="${tr('alerts.email.screenshotAlt')}" width="496" style="width:100%;border-radius:8px;border:1px solid #e2e8f0;">
            </a>` : ''}

            <!-- CTA -->
            <a href="${dashboardUrl}" style="display:inline-block;padding:12px 28px;background:#6366f1;color:#ffffff;text-decoration:none;border-radius:8px;font-size:14px;font-weight:600;">
              ${tr('alerts.email.cta')}
            </a>
          </td>
        </tr>

        <!-- Footer -->
        <tr>
          <td align="${align}" style="padding:16px 32px;background:#f8fafc;border-top:1px solid #e2e8f0;">
            <p style="margin:0;color:#94a3b8;font-size:11px;">
              ${tr('alerts.email.footer', { workspace: workspace.name })}
              ${opts.unsubscribeUrl ? `<br><a href="${opts.unsubscribeUrl}" style="color:#94a3b8;">${tr('alerts.email.unsubscribe')}</a>` : ''}
            </p>
          </td>
        </tr>

      </table>
    </td></tr>
  </table>
</body>
</html>`;

    // Deliverability: a plain-text part (HTML-only mail scores worse) and,
    // when the recipient is a status-page subscriber with a signed link,
    // RFC 8058 one-click List-Unsubscribe headers — Gmail's bulk-sender
    // requirements make both effectively mandatory.
    const headers = opts.unsubscribeUrl ? {
        'List-Unsubscribe': `<${opts.unsubscribeUrl}>`,
        'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
    } : undefined;

    await transporter.sendMail({
        from: SMTP_FROM,
        to: workspace.email,
        subject: tr('alerts.email.subject', {
            severity: severityLabel,
            type: typeLabel,
            domain: domain.url,
        }),
        html,
        text: buildPlainText(`${severityLabel} — ${typeLabel}`, detailLine, domain.url, timestamp),
        headers,
    });

    log.info(
        { to: workspace.email, type: incident.type, domain: domain.url, locale, unsubscribeHeaders: !!headers },
        'Incident email sent'
    );
}

// ============================================================================
// RECOVERY EMAIL — the counterpart to an incident alert
// ============================================================================

/**
 * Tell the workspace an incident closed.
 *
 * Sent once, when the lifecycle auto-resolves a downtime or SSL incident — an
 * operator who was told a site went down is entitled to be told it came back.
 * Deliberately plainer than the incident mail: there is no severity colour, no
 * screenshot, and no call to investigate, because nothing needs doing.
 *
 * Rendered in `workspace.locale`, like every other alert.
 *
 * @param {Object} workspace  — { id, name, email, locale }
 * @param {Object} domain     — { domainId, url }
 * @param {Object} recovery   — { type }
 */
/**
 * @param {{ unsubscribeUrl?: string }} [opts] — per-recipient footer link
 */
async function sendRecoveryEmail(workspace, domain, recovery, opts = {}) {
    if (!workspace.email) {
        log.warn({ workspaceId: workspace.id }, 'No email on workspace, skipping recovery email');
        return;
    }

    const locale = workspace.locale || DEFAULT_LOCALE;
    const rtl = locale === 'ar';
    const tr = (key, params) => t(key, locale, params);
    const dir = rtl ? 'rtl' : 'ltr';
    const align = rtl ? 'right' : 'left';

    const typeLabel = TYPE_KEYS[recovery.type]
        ? tr(TYPE_KEYS[recovery.type])
        : recovery.type.replace(/_/g, ' ');

    const timestamp = new Date().toLocaleString(rtl ? 'ar-AE-u-ca-gregory-nu-latn' : 'en-AE', {
        timeZone: 'Asia/Dubai'
    });
    const dashboardUrl = `${FRONTEND_URL}/domains/${domain.domainId}`;

    const html = `
<!DOCTYPE html>
<html lang="${locale}" dir="${dir}">
<head><meta charset="utf-8"></head>
<body style="margin:0;padding:0;background:#f8fafc;font-family:'Segoe UI',Arial,sans-serif;" dir="${dir}">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#f8fafc;padding:32px 0;">
    <tr><td align="center">
      <table width="560" cellpadding="0" cellspacing="0" dir="${dir}" style="background:#ffffff;border-radius:12px;border:1px solid #e2e8f0;overflow:hidden;">

        <tr>
          <td style="padding:20px 32px;background:#059669;">
            <p style="margin:0;color:#ffffff;font-size:13px;font-weight:600;letter-spacing:.08em;text-transform:uppercase;">
              ${tr('alerts.email.resolved.badge')}
            </p>
          </td>
        </tr>

        <tr>
          <td align="${align}" style="padding:28px 32px 8px;">
            <h2 style="margin:0 0 8px;font-size:18px;color:#0f172a;">${tr('alerts.email.resolved.heading')}</h2>
            <p style="margin:0 0 20px;color:#475569;font-size:14px;line-height:1.6;">
              ${tr('alerts.email.resolved.intro', { type: typeLabel })}
            </p>
          </td>
        </tr>

        <tr>
          <td align="${align}" style="padding:0 32px 8px;">
            <p style="margin:0 0 4px;color:#94a3b8;font-size:12px;">${tr('alerts.email.label.domain')}</p>
            <p style="margin:0 0 16px;color:#0f172a;font-size:14px;" dir="ltr">
              <bdi>${domain.url}</bdi>
            </p>
            <p style="margin:0 0 4px;color:#94a3b8;font-size:12px;">${tr('alerts.email.resolved.label.resolvedAt')}</p>
            <p style="margin:0 0 24px;color:#0f172a;font-size:14px;" dir="ltr"><bdi>${timestamp}</bdi></p>
          </td>
        </tr>

        <tr>
          <td align="${align}" style="padding:0 32px 28px;">
            <a href="${dashboardUrl}" style="display:inline-block;padding:11px 22px;background:#0f172a;color:#ffffff;text-decoration:none;border-radius:6px;font-size:14px;">
              ${tr('alerts.email.resolved.cta')}
            </a>
          </td>
        </tr>

        <tr>
          <td align="${align}" style="padding:16px 32px;background:#f8fafc;border-top:1px solid #e2e8f0;">
            <p style="margin:0;color:#94a3b8;font-size:11px;">
              ${tr('alerts.email.footer', { workspace: workspace.name })}
              ${opts.unsubscribeUrl ? `<br><a href="${opts.unsubscribeUrl}" style="color:#94a3b8;">${tr('alerts.email.unsubscribe')}</a>` : ''}
            </p>
          </td>
        </tr>

      </table>
    </td></tr>
  </table>
</body>
</html>`;

    await transporter.sendMail({
        from: SMTP_FROM,
        to: workspace.email,
        subject: tr('alerts.email.resolved.subject', { type: typeLabel, domain: domain.url }),
        html,
        text: buildPlainText(tr('alerts.email.resolved.subject', { type: typeLabel, domain: domain.url }), '', domain.url, timestamp),
    });

    log.info(
        { to: workspace.email, type: recovery.type, domain: domain.url, locale },
        'Recovery email sent'
    );
}

// ============================================================================
// LOOKUP HELPER — fetch workspace email for a given workspace ID
// ============================================================================

async function getWorkspaceEmail(workspaceId) {
    const { data, error } = await supabaseAdmin
        .from('workspaces')
        // locale drives the language of every alert sent to this workspace —
        // omitting it here silently reverts them all to English.
        .select('id, name, email, locale')
        .eq('id', workspaceId)
        .single();

    if (error || !data) return null;
    return data;
}

module.exports = { sendIncidentEmail, sendRecoveryEmail, getWorkspaceEmail };
