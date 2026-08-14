'use strict';

require('dotenv').config();

const cron = require('node-cron');
const PDFDocument = require('pdfkit');
const nodemailer = require('nodemailer');
const { supabaseAdmin } = require('../config/supabase');
const { logger } = require('../config/logger');

const log = logger.child({ component: 'reports' });

// ── Configuration ───────────────────────────────────────────────────────────
const REPORT_CRON = process.env.REPORT_CRON || '0 9 * * 1';   // Monday 9 AM

// SMTP transporter
const transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: parseInt(process.env.SMTP_PORT, 10) || 587,
    secure: false,    // true for 465, false for other ports
    auth: {
        user: process.env.SMTP_USER,
        pass: process.env.SMTP_PASS
    }
});

// ============================================================================
// PDF GENERATION
// ============================================================================

// DELIBERATELY ENGLISH-ONLY — this is the one alert channel that does not follow
// workspace.locale, and the reason is a hard PDFKit constraint rather than an
// oversight.
//
// Verified rather than assumed: PDFKit's built-in Helvetica is WinAnsi-encoded
// and silently drops Arabic. Rendering Arabic through it throws nothing and
// produces a PDF containing no Arabic codepoints at all — a blank report, with no
// error to notice. Fixing it properly needs three things we have not taken on:
//
//   1. An embedded Arabic TTF/OTF. The only Arabic face in this repo is
//      @fontsource's IBM Plex Sans Arabic, which ships woff/woff2 only —
//      PDFKit cannot embed either format.
//   2. Arabic shaping. PDFKit does no glyph joining, so even with a font
//      embedded, letters render isolated instead of connected.
//   3. Bidi reordering. PDFKit lays text out left-to-right regardless.
//
// Shipping 1 without 2 and 3 would produce disconnected, backwards Arabic —
// worse for an Arabic reader than the English report they get today. So the
// weekly PDF stays English until it is worth doing properly, and
// docs/DEPLOYMENT.md says so where a customer-facing promise might otherwise be
// inferred. Email and WhatsApp alerts DO follow workspace.locale.

/**
 * Generate a white-labeled weekly PDF report for a workspace.
 *
 * English-only by design — see the note above.
 *
 * @param {Object} workspace — Workspace record
 * @param {Object[]} domains — Array of domain records with incidents
 * @param {Date} startDate — Report period start
 * @param {Date} endDate — Report period end
 * @returns {Promise<Buffer>} PDF as a buffer
 */
function generateReport(workspace, domains, startDate, endDate) {
    return new Promise((resolve, reject) => {
        try {
            const doc = new PDFDocument({
                size: 'A4',
                margin: 50,
                info: {
                    Title: `Monitoring Report — ${workspace.name}`,
                    Author: workspace.name,
                    Subject: 'Weekly Uptime & Security Report'
                }
            });

            const chunks = [];
            doc.on('data', chunk => chunks.push(chunk));
            doc.on('end', () => resolve(Buffer.concat(chunks)));
            doc.on('error', reject);

            const formatDate = (d) => new Date(d).toLocaleDateString('en-AE', {
                year: 'numeric', month: 'long', day: 'numeric', timeZone: 'Asia/Dubai'
            });

            // ── Header ──────────────────────────────────────────────────
            doc.fontSize(24)
                .fillColor('#1a1a2e')
                .text(workspace.name, { align: 'center' });

            doc.moveDown(0.3);
            doc.fontSize(14)
                .fillColor('#16213e')
                .text('Weekly Monitoring Report', { align: 'center' });

            doc.moveDown(0.3);
            doc.fontSize(10)
                .fillColor('#666')
                .text(`${formatDate(startDate)} — ${formatDate(endDate)}`, { align: 'center' });

            doc.moveDown(1);

            // ── Summary Statistics ──────────────────────────────────────
            const totalDomains = domains.length;
            const healthyDomains = domains.filter(d => d.last_status === 'healthy').length;
            const uptimePercent = totalDomains > 0
                ? ((healthyDomains / totalDomains) * 100).toFixed(1)
                : '100.0';

            const allIncidents = domains.flatMap(d => d.incidents || []);
            const totalIncidents = allIncidents.length;
            const criticalIncidents = allIncidents.filter(i => i.severity === 'critical').length;

            doc.fontSize(12).fillColor('#1a1a2e');

            // Summary box
            doc.rect(50, doc.y, 495, 80).fill('#f0f4ff').stroke();
            const summaryY = doc.y + 15;

            doc.fillColor('#1a1a2e')
                .fontSize(11)
                .text(`Domains Monitored: ${totalDomains}`, 70, summaryY)
                .text(`Overall Uptime: ${uptimePercent}%`, 70, summaryY + 20)
                .text(`Total Incidents: ${totalIncidents}`, 300, summaryY)
                .text(`Critical Alerts: ${criticalIncidents}`, 300, summaryY + 20);

            doc.y = summaryY + 60;
            doc.moveDown(1);

            // ── Domain Details ──────────────────────────────────────────
            doc.fontSize(14)
                .fillColor('#1a1a2e')
                .text('Domain Status', { underline: true });

            doc.moveDown(0.5);

            for (const domain of domains) {
                const incidents = domain.incidents || [];
                const statusColor = domain.last_status === 'healthy' ? '#27ae60'
                    : domain.last_status === 'defaced' ? '#e74c3c'
                        : '#f39c12';

                doc.fontSize(11)
                    .fillColor('#1a1a2e')
                    .text(domain.url, { continued: true })
                    .fillColor(statusColor)
                    .text(`  [${(domain.last_status || 'unknown').toUpperCase()}]`);

                if (incidents.length > 0) {
                    doc.fontSize(9).fillColor('#666');
                    for (const incident of incidents.slice(0, 5)) {
                        const date = new Date(incident.created_at).toLocaleString('en-AE', {
                            timeZone: 'Asia/Dubai'
                        });
                        doc.text(
                            `  • ${incident.type} (${incident.severity}) — ${date}`,
                            { indent: 20 }
                        );
                    }
                    if (incidents.length > 5) {
                        doc.text(`  ... and ${incidents.length - 5} more`, { indent: 20 });
                    }
                } else {
                    doc.fontSize(9).fillColor('#27ae60')
                        .text('  No incidents this period', { indent: 20 });
                }

                doc.moveDown(0.5);

                // Page break if needed
                if (doc.y > 700) {
                    doc.addPage();
                }
            }

            // ── Footer ──────────────────────────────────────────────────
            doc.moveDown(2);
            doc.fontSize(8)
                .fillColor('#999')
                .text(
                    `Generated automatically on ${new Date().toLocaleString('en-AE', { timeZone: 'Asia/Dubai' })}`,
                    { align: 'center' }
                );

            doc.end();
        } catch (err) {
            reject(err);
        }
    });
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
async function sendReport(workspace, pdfBuffer, startDate, endDate) {
    const formatDate = (d) => new Date(d).toLocaleDateString('en-AE', {
        year: 'numeric', month: 'short', day: 'numeric'
    });

    const mailOptions = {
        from: process.env.SMTP_FROM || process.env.SMTP_USER,
        to: workspace.email,
        subject: `Weekly Monitoring Report — ${formatDate(startDate)} to ${formatDate(endDate)}`,
        html: `
            <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
                <h2 style="color: #1a1a2e;">Weekly Monitoring Report</h2>
                <p>Hi ${workspace.name},</p>
                <p>Please find attached your weekly monitoring report covering
                   <strong>${formatDate(startDate)}</strong> to <strong>${formatDate(endDate)}</strong>.</p>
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
            .select('id, name, email, logo_url')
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
                        id, url, last_status, is_active,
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

module.exports = { startReportCron, generateWeeklyReports, generateReport };
