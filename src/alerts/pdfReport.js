'use strict';

require('dotenv').config();

const cron = require('node-cron');
const PDFDocument = require('pdfkit');
const nodemailer = require('nodemailer');
const { supabaseAdmin } = require('../config/supabase');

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

/**
 * Generate a white-labeled weekly PDF report for an agency.
 *
 * @param {Object} agency — Agency record
 * @param {Object[]} domains — Array of domain records with incidents
 * @param {Date} startDate — Report period start
 * @param {Date} endDate — Report period end
 * @returns {Promise<Buffer>} PDF as a buffer
 */
function generateReport(agency, domains, startDate, endDate) {
    return new Promise((resolve, reject) => {
        try {
            const doc = new PDFDocument({
                size: 'A4',
                margin: 50,
                info: {
                    Title: `Monitoring Report — ${agency.name}`,
                    Author: agency.name,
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
                .text(agency.name, { align: 'center' });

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
 * Send the PDF report via email to the agency.
 *
 * @param {Object} agency — Agency record with email
 * @param {Buffer} pdfBuffer — Generated PDF
 * @param {Date} startDate
 * @param {Date} endDate
 */
async function sendReport(agency, pdfBuffer, startDate, endDate) {
    const formatDate = (d) => new Date(d).toLocaleDateString('en-AE', {
        year: 'numeric', month: 'short', day: 'numeric'
    });

    const mailOptions = {
        from: process.env.SMTP_FROM || process.env.SMTP_USER,
        to: agency.email,
        subject: `Weekly Monitoring Report — ${formatDate(startDate)} to ${formatDate(endDate)}`,
        html: `
            <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
                <h2 style="color: #1a1a2e;">Weekly Monitoring Report</h2>
                <p>Hi ${agency.name},</p>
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
    console.log(`[Reports] ✓ Report sent to ${agency.email}`);
}

// ============================================================================
// WEEKLY REPORT CRON JOB
// ============================================================================

async function generateWeeklyReports() {
    console.log(`[Reports] ─── Weekly report generation started ───`);

    const endDate = new Date();
    const startDate = new Date(endDate);
    startDate.setDate(startDate.getDate() - 7);

    try {
        // Fetch all active agencies
        const { data: agencies, error: agencyErr } = await supabaseAdmin
            .from('agencies')
            .select('id, name, email, logo_url')
            .in('subscription_status', ['active', 'trialing']);

        if (agencyErr || !agencies) {
            console.error('[Reports] Failed to fetch agencies:', agencyErr?.message);
            return;
        }

        for (const agency of agencies) {
            try {
                // Fetch agency's domains with recent incidents
                const { data: domains, error: domainErr } = await supabaseAdmin
                    .from('domains')
                    .select(`
                        id, url, last_status, is_active,
                        incidents:incident_logs (
                            id, type, severity, details, created_at
                        )
                    `)
                    .eq('agency_id', agency.id)
                    .gte('incident_logs.created_at', startDate.toISOString())
                    .order('url');

                if (domainErr) {
                    console.error(`[Reports] Failed to fetch domains for ${agency.name}:`, domainErr.message);
                    continue;
                }

                if (!domains || domains.length === 0) {
                    console.log(`[Reports] No domains for ${agency.name}, skipping.`);
                    continue;
                }

                // Generate & send report
                const pdfBuffer = await generateReport(agency, domains, startDate, endDate);
                await sendReport(agency, pdfBuffer, startDate, endDate);
            } catch (err) {
                console.error(`[Reports] Error generating report for ${agency.name}:`, err.message);
            }
        }
    } catch (err) {
        console.error('[Reports] Weekly report error:', err.message);
    }

    console.log(`[Reports] ─── Weekly report generation complete ───`);
}

// ── Cron Scheduler ──────────────────────────────────────────────────────────
function startReportCron() {
    console.log(`[Reports] Starting weekly report cron: ${REPORT_CRON}`);

    cron.schedule(REPORT_CRON, generateWeeklyReports, {
        scheduled: true,
        timezone: 'Asia/Dubai'
    });
}

// Run if executed directly
if (require.main === module) {
    generateWeeklyReports();
}

module.exports = { startReportCron, generateWeeklyReports, generateReport };
