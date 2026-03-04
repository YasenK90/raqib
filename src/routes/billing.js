'use strict';

const express = require('express');
const axios = require('axios');
const { supabaseAdmin } = require('../config/supabase');
const { rateLimiter } = require('../middleware/rateLimiter');

const router = express.Router();

// ── All billing routes get strict rate-limiting (5 req/min) ─────────────────
router.use(rateLimiter('strict'));

// ============================================================================
// POST /api/billing/checkout — Create a Tap Payments charge session
// ============================================================================
router.post('/checkout', async (req, res) => {
    try {
        const { agency_id, email, name, phone } = req.body;

        if (!agency_id || !email) {
            return res.status(400).json({
                error: 'Bad Request',
                message: 'agency_id and email are required.'
            });
        }

        // Build Tap charge payload
        const chargePayload = {
            amount: 49.00,                                      // Monthly plan price
            currency: process.env.TAP_CURRENCY || 'USD',
            threeDSecure: true,
            save_card: false,
            description: 'Defacement & Uptime Monitoring — Monthly Subscription',
            statement_descriptor: 'MONITOR-SAAS',
            reference: {
                order: agency_id                                // Links charge to agency
            },
            receipt: {
                email: true,
                sms: true
            },
            customer: {
                first_name: name || 'Agency',
                email: email,
                phone: phone ? { country_code: '971', number: phone } : undefined
            },
            source: { id: 'src_all' },                         // Show all payment methods
            redirect: {
                url: process.env.TAP_REDIRECT_URL
            },
            post: {
                url: process.env.WEBHOOK_URL                   // Webhook URL for async notification
            }
        };

        const { data: charge } = await axios.post(
            'https://api.tap.company/v2/charges',
            chargePayload,
            {
                headers: {
                    Authorization: `Bearer ${process.env.TAP_SECRET_KEY}`,
                    'Content-Type': 'application/json'
                },
                timeout: 15000
            }
        );

        // Return the Tap checkout redirect URL
        return res.status(200).json({
            success: true,
            checkout_url: charge.transaction?.url,
            charge_id: charge.id
        });
    } catch (err) {
        console.error('[Billing] Checkout error:', err.response?.data || err.message);
        return res.status(500).json({
            error: 'Payment Error',
            message: 'Unable to create checkout session. Please try again.'
        });
    }
});

// ============================================================================
// POST /api/billing/webhook — Tap Payments async charge notification
// ============================================================================
router.post('/webhook', express.raw({ type: 'application/json' }), async (req, res) => {
    try {
        let event;
        try {
            event = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
        } catch {
            return res.status(400).json({ error: 'Invalid payload' });
        }

        const chargeId = event.id;

        if (!chargeId) {
            return res.status(400).json({ error: 'Missing charge ID' });
        }

        // ── CRITICAL: Verify charge directly with Tap API to prevent spoofing ──
        const { data: verifiedCharge } = await axios.get(
            `https://api.tap.company/v2/charges/${chargeId}`,
            {
                headers: {
                    Authorization: `Bearer ${process.env.TAP_SECRET_KEY}`
                },
                timeout: 10000
            }
        );

        // Only process CAPTURED (successful) charges
        if (verifiedCharge.status !== 'CAPTURED') {
            console.log(`[Billing] Webhook: Charge ${chargeId} status is ${verifiedCharge.status}, skipping.`);
            return res.status(200).json({ received: true, processed: false });
        }

        const agencyId = verifiedCharge.reference?.order;

        if (!agencyId) {
            console.error('[Billing] Webhook: No agency_id in charge reference.');
            return res.status(400).json({ error: 'Missing agency reference' });
        }

        // ── Update agency subscription status ──────────────────────────────
        const { error: updateError } = await supabaseAdmin
            .from('agencies')
            .update({
                subscription_status: 'active',
                tap_customer_id: verifiedCharge.customer?.id || null
            })
            .eq('id', agencyId);

        if (updateError) {
            console.error('[Billing] Webhook: Failed to update agency:', updateError.message);
            return res.status(500).json({ error: 'Database update failed' });
        }

        console.log(`[Billing] ✓ Agency ${agencyId} activated via charge ${chargeId}`);
        return res.status(200).json({ received: true, processed: true });
    } catch (err) {
        console.error('[Billing] Webhook error:', err.message);
        return res.status(500).json({ error: 'Webhook processing failed' });
    }
});

module.exports = router;
