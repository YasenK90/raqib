'use strict';

const axios = require('axios');
const FormData = require('form-data') || null;  // May not be needed — axios handles buffers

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
        console.warn('[WhatsApp] API credentials not configured, skipping alert.');
        return;
    }

    // Lookup agency WhatsApp number
    const { supabaseAdmin } = require('../config/supabase');
    const { data: agency, error } = await supabaseAdmin
        .from('agencies')
        .select('whatsapp_number, name')
        .eq('id', domain.agency_id)
        .single();

    if (error || !agency?.whatsapp_number) {
        console.warn(`[WhatsApp] No WhatsApp number for agency ${domain.agency_id}, skipping.`);
        return;
    }

    try {
        // Step 1: Upload screenshot to WhatsApp media
        const mediaId = await uploadMedia(screenshot);

        // Step 2: Send image message with alert caption
        const messagePayload = {
            messaging_product: 'whatsapp',
            recipient_type: 'individual',
            to: agency.whatsapp_number,
            type: 'image',
            image: {
                id: mediaId,
                caption:
                    `🚨 *DEFACEMENT ALERT*\n\n` +
                    `*Domain:* ${domain.url}\n` +
                    `*Variance:* ${variance.toFixed(1)}%\n` +
                    `*Agency:* ${agency.name}\n` +
                    `*Time:* ${new Date().toLocaleString('en-AE', { timeZone: 'Asia/Dubai' })}\n\n` +
                    `⚠️ Immediate investigation required. ` +
                    `The visual fingerprint of this website has changed beyond the safe threshold.`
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

        console.log(`[WhatsApp] ✓ Alert sent to ${agency.whatsapp_number} for ${domain.url}`);
    } catch (err) {
        console.error(`[WhatsApp] Failed to send alert:`, err.response?.data || err.message);
        throw err;
    }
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

module.exports = { sendDefacementAlert, sendTextAlert, uploadMedia };
