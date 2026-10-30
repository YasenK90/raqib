'use strict';

// ============================================================================
// Webhook alert channel
// ----------------------------------------------------------------------------
// Machine-consumed: one POST of a stable JSON envelope to the workspace's
// HTTPS URL, plus the human text payload for convenience. This is the channel
// that unlocks Zapier/Make/n8n and every integration the product will never
// build natively — so the envelope is a contract: fields appear, never
// disappear, and additions are new keys only.
// ============================================================================

const axios = require('axios');
const { logger } = require('../config/logger');
const { composeIncidentText, composeRecoveryText } = require('./textAlert');

const log = logger.child({ component: 'webhook' });

/**
 * Build the webhook envelope. A stable contract: consumers key off `event`,
 * `incident.type` and `incident.status`.
 */
function buildEnvelope({ event, domain, incident, workspace }) {
    return {
        event,                                   // 'opened' | 'resolved'
        occurred_at: new Date().toISOString(),
        workspace: { id: workspace.id, name: workspace.name },
        domain: { id: domain.domainId ?? null, url: domain.url },
        incident: {
            id: incident.id,
            type: incident.type,
            severity: incident.severity,
            status: incident.status,
            details: incident.details || {},
        },
        // Human-readable rendering for quick paths (Slack applets, logs).
        text: event === 'resolved'
            ? composeRecoveryText({ locale: workspace.locale, domainUrl: domain.url, incident })
            : composeIncidentText({
                locale: workspace.locale, domainUrl: domain.url, incident,
                workspaceName: workspace.name, bold: false,
            }),
    };
}

/**
 * POST the incident envelope to the workspace's webhook URL.
 *
 * @param {Object} args — { event, domain, incident, workspace }
 */
async function sendWebhookAlert({ event, domain, incident, workspace }) {
    if (!workspace.webhook_url) return;

    const payload = buildEnvelope({ event, domain, incident, workspace });

    await axios.post(workspace.webhook_url, payload, {
        headers: { 'Content-Type': 'application/json' },
        timeout: 10000,
    });

    log.info({ domain: domain.url, type: incident.type, event, locale: workspace.locale || 'en' }, 'Webhook alert sent');
}

module.exports = { sendWebhookAlert, buildEnvelope };
