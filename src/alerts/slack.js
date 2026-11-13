'use strict';

// ============================================================================
// Slack alert channel
// ----------------------------------------------------------------------------
// One POST per alert to the workspace's incoming-webhook URL. The URL is both
// the address and the credential — Slack scopes it to one channel at creation —
// so it lives on the workspace row (`slack_webhook_url`), like whatsapp_number,
// and no env credential is needed for this channel.
// ============================================================================

const axios = require('axios');
const { logger } = require('../config/logger');
const { composeIncidentText, composeRecoveryText } = require('./textAlert');

const log = logger.child({ component: 'slack' });

/**
 * Send an incident alert to the workspace's Slack channel.
 *
 * @param {Object} domain    — { url }
 * @param {Object} incident  — { type, severity, details }
 * @param {Object} workspace — { slack_webhook_url, name, locale }
 */
async function sendSlackIncidentAlert(domain, incident, workspace) {
    if (!workspace.slack_webhook_url) return;

    const text = composeIncidentText({
        locale: workspace.locale,
        domainUrl: domain.url,
        incident,
        workspaceName: workspace.name,
        bold: false   // Slack's mrkdwn differs; the plain form cannot garble
    });

    await axios.post(
        workspace.slack_webhook_url,
        { text },
        { timeout: 10000 }
    );

    log.info({ domain: domain.url, type: incident.type, locale: workspace.locale || 'en' }, 'Slack alert sent');
}

/**
 * Tell the workspace an incident closed. Recoveries are receipts, not alarms —
 * plain text, same language contract.
 */
async function sendSlackRecoveryAlert(domain, incident, workspace) {
    if (!workspace.slack_webhook_url) return;

    await axios.post(
        workspace.slack_webhook_url,
        {
            text: composeRecoveryText({
                locale: workspace.locale,
                domainUrl: domain.url,
                incident
            })
        },
        { timeout: 10000 }
    );

    log.info({ domain: domain.url, type: incident.type }, 'Slack recovery sent');
}

module.exports = { sendSlackIncidentAlert, sendSlackRecoveryAlert };
