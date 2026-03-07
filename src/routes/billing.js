'use strict';

const express = require('express');
const axios = require('axios');
const { supabaseAdmin } = require('../config/supabase');
const { requireAuth } = require('../middleware/auth');
const { rateLimiter } = require('../middleware/rateLimiter');
const { PLANS, getPlan, isUpgrade, isDowngrade } = require('../config/plans');
const { logger } = require('../config/logger');

const log = logger.child({ component: 'billing' });
const router = express.Router();

// Strict rate-limiting on all billing routes (5 req/min)
router.use(rateLimiter('strict'));

// ============================================================================
// GET /api/billing/plans — Return plan definitions (public)
// ============================================================================
router.get('/plans', (_req, res) => {
    return res.status(200).json({ success: true, plans: PLANS });
});

// ============================================================================
// GET /api/billing/current — Agency's billing state
// ============================================================================
router.get('/current', requireAuth, async (req, res) => {
    try {
        const { data: membership, error } = await supabaseAdmin
            .from('memberships')
            .select('workspace:workspaces(id, subscription_status, plan_tier, max_domains, trial_ends_at, current_period_start, current_period_end, cancel_at_period_end, pending_plan_tier, tap_customer_id)')
            .eq('user_id', req.user.id)
            .limit(1)
            .single();

        if (error || !membership?.workspace) {
            return res.status(404).json({ error: 'Workspace not found.' });
        }

        const ws = membership.workspace;
        const plan = getPlan(ws.plan_tier);

        return res.status(200).json({
            success: true,
            billing: {
                subscription_status: ws.subscription_status,
                plan_tier: ws.plan_tier,
                plan,
                max_domains: ws.max_domains,
                trial_ends_at: ws.trial_ends_at,
                current_period_start: ws.current_period_start,
                current_period_end: ws.current_period_end,
                cancel_at_period_end: ws.cancel_at_period_end,
                pending_plan_tier: ws.pending_plan_tier,
                has_payment_method: !!ws.tap_customer_id
            }
        });
    } catch (err) {
        log.error({ err }, 'Failed to fetch billing state');
        return res.status(500).json({ error: 'Failed to fetch billing state.' });
    }
});

// ============================================================================
// POST /api/billing/checkout — Create Tap charge for upgrade
// ============================================================================
router.post('/checkout', requireAuth, async (req, res) => {
    try {
        const { target_tier } = req.body;

        if (!target_tier || !getPlan(target_tier)) {
            return res.status(400).json({ error: 'Invalid target_tier.' });
        }

        // Fetch workspace via membership
        const { data: membership, error: memberErr } = await supabaseAdmin
            .from('memberships')
            .select('workspace:workspaces(id, email, name, plan_tier, subscription_status, tap_customer_id, cancel_at_period_end, current_period_end)')
            .eq('user_id', req.user.id)
            .limit(1)
            .single();

        if (memberErr || !membership?.workspace) {
            return res.status(404).json({ error: 'Workspace not found.' });
        }

        const ws = membership.workspace;

        if (target_tier === ws.plan_tier) {
            return res.status(400).json({ error: 'Already on this plan.' });
        }

        const targetPlan = getPlan(target_tier);

        // Downgrade: no charge — schedule for period end
        if (isDowngrade(ws.plan_tier, target_tier)) {
            const { error: updateErr } = await supabaseAdmin
                .from('workspaces')
                .update({ pending_plan_tier: target_tier })
                .eq('id', ws.id);

            if (updateErr) throw updateErr;

            log.info({ workspaceId: ws.id, from: ws.plan_tier, to: target_tier }, 'Downgrade scheduled');
            return res.status(200).json({
                success: true,
                downgrade_scheduled: true,
                effective_at: ws.current_period_end,
                message: `Downgrade to ${target_tier} will take effect at the end of your current billing period.`
            });
        }

        // Upgrade: create Tap charge
        const chargePayload = {
            amount: targetPlan.price,
            currency: targetPlan.currency,
            threeDSecure: true,
            save_card: true,
            description: `Defacement Monitor — ${targetPlan.label} Plan`,
            statement_descriptor: 'MONITOR-SAAS',
            reference: {
                order: `${ws.id}::${target_tier}`
            },
            receipt: { email: true, sms: true },
            customer: {
                first_name: ws.name || 'Workspace',
                email: ws.email,
                ...(ws.tap_customer_id && { id: ws.tap_customer_id })
            },
            source: { id: 'src_all' },
            redirect: { url: process.env.TAP_REDIRECT_URL },
            post: { url: process.env.WEBHOOK_URL }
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

        log.info({ workspaceId: ws.id, chargeId: charge.id, tier: target_tier }, 'Checkout charge created');

        return res.status(200).json({
            success: true,
            checkout_url: charge.transaction?.url,
            charge_id: charge.id
        });
    } catch (err) {
        log.error({ err: err.response?.data || err.message }, 'Checkout error');
        return res.status(500).json({ error: 'Unable to create checkout session.' });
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
            if (Buffer.isBuffer(event)) event = JSON.parse(event.toString());
        } catch {
            return res.status(400).json({ error: 'Invalid payload' });
        }

        const chargeId = event.id;
        if (!chargeId) {
            return res.status(400).json({ error: 'Missing charge ID' });
        }

        // Verify charge with Tap API
        const { data: verified } = await axios.get(
            `https://api.tap.company/v2/charges/${chargeId}`,
            {
                headers: { Authorization: `Bearer ${process.env.TAP_SECRET_KEY}` },
                timeout: 10000
            }
        );

        if (verified.status !== 'CAPTURED') {
            log.info({ chargeId, status: verified.status }, 'Webhook: non-captured charge, skipping');
            return res.status(200).json({ received: true, processed: false });
        }

        // Parse reference: "workspaceId::targetTier"
        const ref = verified.reference?.order || '';
        const [workspaceId, targetTier] = ref.includes('::') ? ref.split('::') : [ref, 'professional'];

        if (!workspaceId) {
            log.error({ chargeId }, 'Webhook: no workspace_id in charge reference');
            return res.status(400).json({ error: 'Missing workspace reference' });
        }

        const plan = getPlan(targetTier);
        if (!plan) {
            log.error({ chargeId, targetTier }, 'Webhook: invalid tier in reference');
            return res.status(400).json({ error: 'Invalid plan tier in reference' });
        }

        const now = new Date();
        const periodEnd = new Date(now);
        periodEnd.setDate(periodEnd.getDate() + 30);

        // Update workspace
        const { error: updateErr } = await supabaseAdmin
            .from('workspaces')
            .update({
                subscription_status: 'active',
                plan_tier: targetTier,
                max_domains: plan.max_domains,
                tap_customer_id: verified.customer?.id || null,
                current_period_start: now.toISOString(),
                current_period_end: periodEnd.toISOString(),
                cancel_at_period_end: false,
                pending_plan_tier: null,
                trial_ends_at: null
            })
            .eq('id', workspaceId);

        if (updateErr) {
            log.error({ err: updateErr, workspaceId }, 'Webhook: workspace update failed');
            return res.status(500).json({ error: 'Database update failed' });
        }

        // Insert invoice
        const { error: invoiceErr } = await supabaseAdmin
            .from('invoices')
            .insert({
                workspace_id: workspaceId,
                tap_charge_id: chargeId,
                amount: verified.amount,
                currency: verified.currency || 'USD',
                status: 'paid',
                description: `${plan.label} Plan — Monthly`,
                plan_tier: targetTier,
                period_start: now.toISOString(),
                period_end: periodEnd.toISOString(),
                paid_at: now.toISOString()
            });

        if (invoiceErr) {
            log.error({ err: invoiceErr, workspaceId }, 'Webhook: invoice insert failed');
            // Non-fatal — workspace is already updated
        }

        log.info({ workspaceId, chargeId, tier: targetTier }, 'Workspace activated via webhook');
        return res.status(200).json({ received: true, processed: true });
    } catch (err) {
        log.error({ err: err.message }, 'Webhook error');
        return res.status(500).json({ error: 'Webhook processing failed' });
    }
});

// ============================================================================
// POST /api/billing/cancel — Set cancel_at_period_end = true
// ============================================================================
router.post('/cancel', requireAuth, async (req, res) => {
    try {
        const { data: membership, error: fetchErr } = await supabaseAdmin
            .from('memberships')
            .select('workspace:workspaces(id, subscription_status, cancel_at_period_end, current_period_end)')
            .eq('user_id', req.user.id)
            .limit(1)
            .single();

        if (fetchErr || !membership?.workspace) {
            return res.status(404).json({ error: 'Workspace not found.' });
        }

        const ws = membership.workspace;

        if (ws.subscription_status !== 'active') {
            return res.status(400).json({ error: 'Only active subscriptions can be canceled.' });
        }

        if (ws.cancel_at_period_end) {
            return res.status(400).json({ error: 'Cancellation already pending.' });
        }

        const { error: updateErr } = await supabaseAdmin
            .from('workspaces')
            .update({ cancel_at_period_end: true })
            .eq('id', ws.id);

        if (updateErr) throw updateErr;

        log.info({ workspaceId: ws.id }, 'Cancellation scheduled');
        return res.status(200).json({
            success: true,
            cancel_at_period_end: true,
            current_period_end: ws.current_period_end,
            message: 'Your subscription will be canceled at the end of the current billing period.'
        });
    } catch (err) {
        log.error({ err }, 'Cancel error');
        return res.status(500).json({ error: 'Failed to cancel subscription.' });
    }
});

// ============================================================================
// POST /api/billing/reactivate — Undo pending cancellation
// ============================================================================
router.post('/reactivate', requireAuth, async (req, res) => {
    try {
        const { data: membership, error: fetchErr } = await supabaseAdmin
            .from('memberships')
            .select('workspace:workspaces(id, subscription_status, cancel_at_period_end)')
            .eq('user_id', req.user.id)
            .limit(1)
            .single();

        if (fetchErr || !membership?.workspace) {
            return res.status(404).json({ error: 'Workspace not found.' });
        }

        const ws = membership.workspace;

        if (!ws.cancel_at_period_end) {
            return res.status(400).json({ error: 'No pending cancellation to undo.' });
        }

        const { error: updateErr } = await supabaseAdmin
            .from('workspaces')
            .update({ cancel_at_period_end: false, pending_plan_tier: null })
            .eq('id', ws.id);

        if (updateErr) throw updateErr;

        log.info({ workspaceId: ws.id }, 'Cancellation reversed');
        return res.status(200).json({
            success: true,
            cancel_at_period_end: false,
            message: 'Your subscription will continue as normal.'
        });
    } catch (err) {
        log.error({ err }, 'Reactivate error');
        return res.status(500).json({ error: 'Failed to reactivate subscription.' });
    }
});

// ============================================================================
// GET /api/billing/invoices — Paginated payment history
// ============================================================================
router.get('/invoices', requireAuth, async (req, res) => {
    try {
        const page = Math.max(1, parseInt(req.query.page) || 1);
        const limit = Math.min(50, Math.max(1, parseInt(req.query.limit) || 20));
        const offset = (page - 1) * limit;

        const { data: membership } = await supabaseAdmin
            .from('memberships')
            .select('workspace_id')
            .eq('user_id', req.user.id)
            .limit(1)
            .single();

        if (!membership) {
            return res.status(404).json({ error: 'Workspace not found.' });
        }

        const { data: invoices, error, count } = await supabaseAdmin
            .from('invoices')
            .select('*', { count: 'exact' })
            .eq('workspace_id', membership.workspace_id)
            .order('created_at', { ascending: false })
            .range(offset, offset + limit - 1);

        if (error) throw error;

        return res.status(200).json({
            success: true,
            invoices: invoices || [],
            pagination: {
                page,
                limit,
                total: count || 0,
                pages: Math.ceil((count || 0) / limit)
            }
        });
    } catch (err) {
        log.error({ err }, 'Invoices fetch error');
        return res.status(500).json({ error: 'Failed to fetch invoices.' });
    }
});

module.exports = router;
