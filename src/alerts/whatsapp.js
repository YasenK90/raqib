'use strict';

const axios = require('axios');
const { logger } = require('../config/logger');
const { t, DEFAULT_LOCALE } = require('../i18n');
const { composeIncidentText } = require('./textAlert');

const log = logger.child({ component: 'whatsapp' });

// ── Configuration ───────────────────────────────────────────────────────────
const WA_API_VERSION = process.env.WHATSAPP_API_VERSION || 'v21.0';
const WA_PHONE_ID = process.env.WHATSAPP_PHONE_NUMBER_ID;
const WA_TOKEN = process.env.WHATSAPP_ACCESS_TOKEN;
const WA_BASE_URL = `https://graph.facebook.com/${WA_API_VERSION}/${WA_PHONE_ID}`;

/**
 * Upload a media file (screenshot) to WhatsApp Cloud API.
 *
 * @param {Buffer} imageBuffer — PNG screenshot buffer
 * @returns {Promise<string>} media_id for use in messages
 */
async function uploadMedia(imageBuffer) {
    const formData = new (require('form-data'))();
    formData.append('messaging_product', 'whatsapp');
    formData.append('type', 'image/png');
    formData.append('file', imageBuffer, {
        filename: 'defacement-alert.png',
        contentType: 'image/png'
    });

    const { data } = await axios.post(
        `${WA_BASE_URL}/media`,
        formData,
        {
            headers: {
                Authorization: `Bearer ${WA_TOKEN}`,
                ...formData.getHeaders()
            },
            timeout: 30000
        }
    );

    return data.id;
}

/**
 * Send a WhatsApp image message with a defacement alert.
 *
 * @param {Object} domain — Domain record from database
 * @param {number} variance — Visual variance percentage
 * @param {Buffer} screenshot — PNG screenshot buffer
 */
async function sendDefacementAlert(domain, variance, screenshot) {
    if (!WA_PHONE_ID || !WA_TOKEN) {
        log.warn('API credentials not configured, skipping alert');
        return;
    }

    // Lookup workspace WhatsApp number + notification language
    const { supabaseAdmin } = require('../config/supabase');
    const { data: workspace, error } = await supabaseAdmin
        .from('workspaces')
        .select('whatsapp_number, name, locale')
        .eq('id', domain.workspace_id)
        .single();

    if (error || !workspace?.whatsapp_number) {
        log.warn({ workspaceId: domain.workspace_id }, 'No WhatsApp number for workspace, skipping');
        return;
    }

    // workspace.locale, not the actor's: one WhatsApp number, one language.
    const locale = workspace.locale || DEFAULT_LOCALE;
    const tr = (key, params) => t(key, locale, params);
    // Gregorian in Dubai time for both locales — operators match these against
    // server logs, and Latin digits stay legible inside an RTL caption.
    const timestamp = new Date().toLocaleString(
        locale === 'ar' ? 'ar-AE-u-ca-gregory-nu-latn' : 'en-AE',
        { timeZone: 'Asia/Dubai' }
    );

    try {
        // Step 1: Upload screenshot to WhatsApp media
        const mediaId = await uploadMedia(screenshot);

        // Step 2: Send image message with alert caption.
        // The URL and the percentage are wrapped in U+2066/U+2069 (LTR isolate)
        // so an RTL caption cannot reorder them — without it, "example.com/a"
        // and "40.2%" render with their parts transposed in Arabic.
        const ltr = (s) => (locale === 'ar' ? `⁦${s}⁩` : String(s));
        const messagePayload = {
            messaging_product: 'whatsapp',
            recipient_type: 'individual',
            to: workspace.whatsapp_number,
            type: 'image',
            image: {
                id: mediaId,
                caption:
                    `🚨 *${tr('alerts.whatsapp.title')}*\n\n` +
                    `*${tr('alerts.whatsapp.domain')}:* ${ltr(domain.url)}\n` +
                    `*${tr('alerts.whatsapp.variance')}:* ${ltr(`${variance.toFixed(1)}%`)}\n` +
                    `*${tr('alerts.whatsapp.workspace')}:* ${workspace.name}\n` +
                    `*${tr('alerts.whatsapp.time')}:* ${ltr(timestamp)}\n\n` +
                    `⚠️ ${tr('alerts.whatsapp.action')}`
            }
        };

        await axios.post(
            `${WA_BASE_URL}/messages`,
            messagePayload,
            {
                headers: {
                    Authorization: `Bearer ${WA_TOKEN}`,
                    'Content-Type': 'application/json'
                },
                timeout: 15000
            }
        );

        log.info({ to: workspace.whatsapp_number, domain: domain.url, locale }, 'Alert sent');
    } catch (err) {
        log.error({ err: err.response?.data || err.message, domain: domain.url }, 'Failed to send alert');
        throw err;
    }
}

/**
 * Compose and send a plain-text incident alert — the non-defacement branch of
 * the WhatsApp channel. The image alert is screenshot-first by nature; for a
 * downtime or SSL incident the message is the same fields the email renders,
 * as text, in the workspace's language.
 *
 * @param {Object} domain    — { url }
 * @param {Object} incident  — { type, severity, details }
 * @param {Object} workspace — { whatsapp_number, name, locale }
 */
async function sendTextIncidentAlert(domain, incident, workspace) {
    if (!WA_PHONE_ID || !WA_TOKEN) return;

    const body = composeIncidentText({
        locale: workspace.locale,
        domainUrl: domain.url,
        incident,
        workspaceName: workspace.name,
        bold: true   // WhatsApp markdown
    });

    await sendTextAlert(workspace.whatsapp_number, body);

    log.info({ to: workspace.whatsapp_number, domain: domain.url, type: incident.type, locale: workspace.locale || 'en' }, 'Text alert sent');
}

/**
 * Send a plain text WhatsApp message (for downtime alerts, etc.)
 */
async function sendTextAlert(phoneNumber, message) {
    if (!WA_PHONE_ID || !WA_TOKEN) return;

    await axios.post(
        `${WA_BASE_URL}/messages`,
        {
            messaging_product: 'whatsapp',
            recipient_type: 'individual',
            to: phoneNumber,
            type: 'text',
            text: { body: message }
        },
        {
            headers: {
                Authorization: `Bearer ${WA_TOKEN}`,
                'Content-Type': 'application/json'
            },
            timeout: 15000
        }
    );
}

/**
 * Send a WhatsApp TEMPLATE message — the only legal way to business-initiate
 * a conversation outside the 24h customer-service window. The template must
 * be approved in the Meta Business Manager first; its name and language come
 * from env so operators can match whatever they registered:
 *
 *   WHATSAPP_ALERT_TEMPLATE=sentinel_incident_alert
 *   WHATSAPP_ALERT_TEMPLATE_LANGUAGE=en_US
 *
 * The template's body placeholders ({{1}}, {{2}}, …) are filled positionally
 * from `parameters`. Unconfigured env → the send is skipped with a warning,
 * same discipline as the other channel transports.
 *
 * @param {string} phoneNumber — E.164-ish destination (no WhatsApp prefix)
 * @param {string[]} parameters — body parameter values, in template order
 * @returns {Promise<boolean>} true when a send was attempted and accepted
 */
async function sendTemplateAlert(phoneNumber, parameters) {
    const templateName = process.env.WHATSAPP_ALERT_TEMPLATE;
    if (!WA_PHONE_ID || !WA_TOKEN || !templateName) {
        log.warn({ to: phoneNumber ? '[set]' : '[missing]' },
            'WhatsApp template alert skipped — WHATSAPP_ALERT_TEMPLATE or API credentials not configured');
        return false;
    }

    await axios.post(
        `${WA_BASE_URL}/messages`,
        {
            messaging_product: 'whatsapp',
            recipient_type: 'individual',
            to: phoneNumber,
            type: 'template',
            template: {
                name: templateName,
                language: { code: process.env.WHATSAPP_ALERT_TEMPLATE_LANGUAGE || 'en_US' },
                components: [{
                    type: 'body',
                    parameters: parameters.map(p => ({ type: 'text', text: String(p) })),
                }],
            },
        },
        {
            headers: {
                Authorization: `Bearer ${WA_TOKEN}`,
                'Content-Type': 'application/json'
            },
            timeout: 15000
        }
    );

    return true;
}

module.exports = { sendDefacementAlert, sendTextAlert, sendTextIncidentAlert, sendTemplateAlert, uploadMedia };
