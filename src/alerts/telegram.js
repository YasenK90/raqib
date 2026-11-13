'use strict';

// ============================================================================
// Telegram alert channel
// ----------------------------------------------------------------------------
// Bot API sendMessage: one env-global bot token (TELEGRAM_BOT_TOKEN — the bot
// is the product's, like the WhatsApp phone number ID), and the chat the
// workspace pointed it at (`telegram_chat_id` on the workspace row — the chat
// id is per-workspace the way whatsapp_number is).
// ============================================================================

const axios = require('axios');
const { logger } = require('../config/logger');
const { composeIncidentText, composeRecoveryText } = require('./textAlert');

const log = logger.child({ component: 'telegram' });

const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN;
const API_BASE = BOT_TOKEN ? `https://api.telegram.org/bot${BOT_TOKEN}` : null;

async function postMessage(chatId, text) {
    if (!API_BASE) {
        log.warn('TELEGRAM_BOT_TOKEN not configured, skipping alert');
        return;
    }

    // parse_mode deliberately unset: the composer produces plain text, and
    // Telegram's MarkdownV2 treats a dozen common characters as syntax — a
    // domain URL with a dot-underscore sequence would 400 the whole send.
    await axios.post(
        `${API_BASE}/sendMessage`,
        { chat_id: chatId, text, disable_web_page_preview: true },
        { timeout: 10000 }
    );
}

/**
 * Send an incident alert to the workspace's Telegram chat.
 *
 * @param {Object} domain    — { url }
 * @param {Object} incident  — { type, severity, details }
 * @param {Object} workspace — { telegram_chat_id, name, locale }
 */
async function sendTelegramIncidentAlert(domain, incident, workspace) {
    if (!workspace.telegram_chat_id) return;

    const text = composeIncidentText({
        locale: workspace.locale,
        domainUrl: domain.url,
        incident,
        workspaceName: workspace.name,
        bold: false
    });

    await postMessage(workspace.telegram_chat_id, text);

    log.info({ domain: domain.url, type: incident.type, locale: workspace.locale || 'en' }, 'Telegram alert sent');
}

/**
 * Tell the workspace an incident closed. Same receipt-not-alarm rule as Slack.
 */
async function sendTelegramRecoveryAlert(domain, incident, workspace) {
    if (!workspace.telegram_chat_id) return;

    await postMessage(
        workspace.telegram_chat_id,
        composeRecoveryText({
            locale: workspace.locale,
            domainUrl: domain.url,
            incident
        })
    );

    log.info({ domain: domain.url, type: incident.type }, 'Telegram recovery sent');
}

module.exports = { sendTelegramIncidentAlert, sendTelegramRecoveryAlert };
