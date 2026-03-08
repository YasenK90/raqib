'use strict';

const nodemailer = require('nodemailer');
const { supabaseAdmin } = require('../config/supabase');
const { logger } = require('../config/logger');

const log = logger.child({ component: 'incident-email' });

// ── SMTP transporter (same config as pdfReport.js) ──────────────────────────
const transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: parseInt(process.env.SMTP_PORT, 10) || 587,
    secure: false,
    auth: {
        user: process.env.SMTP_USER,
        pass: process.env.SMTP_PASS
    }
});

const FRONTEND_URL = process.env.FRONTEND_URL || 'http://localhost:5173';
const SMTP_FROM = process.env.SMTP_FROM || process.env.SMTP_USER;

// ── Type labels ─────────────────────────────────────────────────────────────
const TYPE_LABELS = {
    downtime: 'Downtime',
    defacement: 'Defacement',
    ssl_expiry: 'SSL Expired',
    ssl_warning: 'SSL Warning',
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
 * @param {Object} workspace  — { id, name, email }
 * @param {Object} domain     — { domainId, url }
 * @param {Object} incident   — { type, severity, details, screenshot_url }
 */
async function sendIncidentEmail(workspace, domain, incident) {
    if (!workspace.email) {
        log.warn({ workspaceId: workspace.id }, 'No email on workspace, skipping incident email');
        return;
    }

    const typeLabel = TYPE_LABELS[incident.type] || incident.type.replace(/_/g, ' ');
    const severityColor = SEVERITY_COLORS[incident.severity] || '#64748b';
    const timestamp = new Date().toLocaleString('en-AE', { timeZone: 'Asia/Dubai' });
    const dashboardUrl = `${FRONTEND_URL}/domains/${domain.domainId}`;

    // Build detail line based on incident type
    let detailLine = '';
    if (incident.type === 'defacement' && incident.details?.variance != null) {
        detailLine = `Visual variance: ${incident.details.variance.toFixed(1)}%`;
    } else if (incident.type === 'downtime') {
        detailLine = `Status code: ${incident.details?.status_code || 'Timeout'}`;
    } else if (incident.details?.message) {
        detailLine = incident.details.message;
    }

    const html = `
<!DOCTYPE html>
<html>
<head><meta charset="utf-8"></head>
<body style="margin:0;padding:0;background:#f8fafc;font-family:'Segoe UI',Arial,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#f8fafc;padding:32px 0;">
    <tr><td align="center">
      <table width="560" cellpadding="0" cellspacing="0" style="background:#ffffff;border-radius:12px;border:1px solid #e2e8f0;overflow:hidden;">

        <!-- Header -->
        <tr>
          <td style="background:${severityColor};padding:20px 32px;">
            <span style="color:#ffffff;font-size:13px;font-weight:600;text-transform:uppercase;letter-spacing:0.05em;">
              ${incident.severity} — ${typeLabel}
            </span>
          </td>
        </tr>

        <!-- Body -->
        <tr>
          <td style="padding:32px;">
            <h2 style="margin:0 0 8px;font-size:18px;color:#0f172a;">Incident Detected</h2>
            <p style="margin:0 0 24px;color:#64748b;font-size:14px;">
              An automated check has detected an issue with one of your monitored domains.
            </p>

            <table width="100%" cellpadding="0" cellspacing="0" style="margin-bottom:24px;">
              <tr>
                <td style="padding:10px 0;border-bottom:1px solid #f1f5f9;">
                  <span style="color:#94a3b8;font-size:12px;text-transform:uppercase;">Domain</span><br>
                  <span style="color:#0f172a;font-size:14px;font-weight:600;">${domain.url}</span>
                </td>
              </tr>
              <tr>
                <td style="padding:10px 0;border-bottom:1px solid #f1f5f9;">
                  <span style="color:#94a3b8;font-size:12px;text-transform:uppercase;">Type</span><br>
                  <span style="color:#0f172a;font-size:14px;">${typeLabel}</span>
                </td>
              </tr>
              <tr>
                <td style="padding:10px 0;border-bottom:1px solid #f1f5f9;">
                  <span style="color:#94a3b8;font-size:12px;text-transform:uppercase;">Severity</span><br>
                  <span style="color:${severityColor};font-size:14px;font-weight:600;">${incident.severity.toUpperCase()}</span>
                </td>
              </tr>
              ${detailLine ? `
              <tr>
                <td style="padding:10px 0;border-bottom:1px solid #f1f5f9;">
                  <span style="color:#94a3b8;font-size:12px;text-transform:uppercase;">Details</span><br>
                  <span style="color:#0f172a;font-size:14px;">${detailLine}</span>
                </td>
              </tr>` : ''}
              <tr>
                <td style="padding:10px 0;border-bottom:1px solid #f1f5f9;">
                  <span style="color:#94a3b8;font-size:12px;text-transform:uppercase;">Detected At</span><br>
                  <span style="color:#0f172a;font-size:14px;">${timestamp}</span>
                </td>
              </tr>
            </table>

            ${incident.screenshot_url ? `
            <p style="margin:0 0 8px;color:#94a3b8;font-size:12px;text-transform:uppercase;">Screenshot</p>
            <a href="${incident.screenshot_url}" target="_blank" style="display:block;margin-bottom:24px;">
              <img src="${incident.screenshot_url}" alt="Incident screenshot" width="496" style="width:100%;border-radius:8px;border:1px solid #e2e8f0;">
            </a>` : ''}

            <!-- CTA -->
            <a href="${dashboardUrl}" style="display:inline-block;padding:12px 28px;background:#6366f1;color:#ffffff;text-decoration:none;border-radius:8px;font-size:14px;font-weight:600;">
              View in Dashboard
            </a>
          </td>
        </tr>

        <!-- Footer -->
        <tr>
          <td style="padding:16px 32px;background:#f8fafc;border-top:1px solid #e2e8f0;">
            <p style="margin:0;color:#94a3b8;font-size:11px;">
              Sentinel — Automated monitoring alert for ${workspace.name}. Do not reply to this email.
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
        subject: `[${incident.severity.toUpperCase()}] ${typeLabel} — ${domain.url}`,
        html,
    });

    log.info({ to: workspace.email, type: incident.type, domain: domain.url }, 'Incident email sent');
}

// ============================================================================
// LOOKUP HELPER — fetch workspace email for a given workspace ID
// ============================================================================

async function getWorkspaceEmail(workspaceId) {
    const { data, error } = await supabaseAdmin
        .from('workspaces')
        .select('id, name, email')
        .eq('id', workspaceId)
        .single();

    if (error || !data) return null;
    return data;
}

module.exports = { sendIncidentEmail, getWorkspaceEmail };
