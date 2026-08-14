'use strict';

const express = require('express');
const crypto = require('crypto');
const axios = require('axios');
const { supabaseAdmin } = require('../config/supabase');
const { requireAuth, requireWorkspace, requireRole } = require('../middleware/auth');
const { rateLimiter } = require('../middleware/rateLimiter');
const { PLANS, getPlan, isDowngrade } = require('../config/plans');
const { logger } = require('../config/logger');
const { t } = require('../i18n');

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
// GET /api/billing/current — Workspace billing state
// ============================================================================
router.get('/current', requireAuth, requireWorkspace, async (req, res) => {
    try {
        const ws = req.workspace;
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
        return res.status(500).json({
            error: 'BillingStateFailed',
            message: t('errors.billing.stateFailed', req.locale)
        });
    }
});

// ============================================================================
// POST /api/billing/checkout — Create Tap charge for upgrade
// Requires owner role — only owners can change billing.
// ============================================================================
router.post('/checkout', requireAuth, requireWorkspace, requireRole('owner'), async (req, res) => {
    try {
        const { target_tier } = req.body;

        if (!target_tier || !getPlan(target_tier)) {
            return res.status(400).json({
                error: 'InvalidTargetTier',
                message: t('errors.billing.invalidTargetTier', req.locale)
            });
        }

        const ws = req.workspace;

        if (target_tier === ws.plan_tier) {
            return res.status(400).json({
                error: 'AlreadyOnPlan',
                message: t('errors.billing.alreadyOnPlan', req.locale)
            });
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
                message: t('messages.billing.downgradeScheduled', req.locale, { plan: target_tier })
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
        return res.status(500).json({
            error: 'CheckoutFailed',
            message: t('errors.billing.checkoutFailed', req.locale)
        });
    }
});

// ============================================================================
// POST /api/billing/webhook — Tap Payments async charge notification
//
// Every response below is read by Tap, not by a person, so these strings stay
// English deliberately: they are diagnostic codes for a machine, and there is no
// authenticated caller on this route, so `req.locale` does not exist.
// ============================================================================
router.post('/webhook', express.raw({ type: 'application/json' }), async (req, res) => {
    try {
        // ── Signature verification ──────────────────────────────────────
        const webhookSecret = process.env.TAP_WEBHOOK_SECRET;
        if (webhookSecret) {
            const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.from(req.body);
            const signature = req.headers['x-tap-signature'] || req.headers['hashstring'] || '';

            const expected = crypto
                .createHmac('sha256', webhookSecret)
                .update(rawBody)
                .digest('hex');

            if (!signature || !crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) {
                log.warn({ signature: signature.slice(0, 8) + '...' }, 'Webhook: invalid signature');
                return res.status(401).json({ error: 'Invalid webhook signature' });
            }
        } else {
            log.warn('TAP_WEBHOOK_SECRET not set — webhook signature verification disabled');
        }

        let event;
        try {
            const raw = Buffer.isBuffer(req.body) ? req.body.toString() : req.body;
            event = typeof raw === 'string' ? JSON.parse(raw) : raw;
        } catch {
            return res.status(400).json({ error: 'Invalid payload' });
        }

        const chargeId = event.id;
        if (!chargeId) {
            return res.status(400).json({ error: 'Missing charge ID' });
        }

        // ── Idempotency: skip if this charge was already processed ──────
        const { data: existingInvoice } = await supabaseAdmin
            .from('invoices')
            .select('id')
            .eq('tap_charge_id', chargeId)
            .limit(1)
            .maybeSingle();

        if (existingInvoice) {
            log.info({ chargeId }, 'Webhook: charge already processed (idempotent skip)');
            return res.status(200).json({ received: true, processed: false, reason: 'duplicate' });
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

        // Parse reference: "workspaceId::targetTier" — strict split, max 2 parts
        const ref = verified.reference?.order || '';
        const parts = ref.split('::');
        const workspaceId = parts[0];
        const targetTier = parts[1];

        if (!workspaceId || !targetTier) {
            log.error({ chargeId, ref }, 'Webhook: malformed reference');
            return res.status(400).json({ error: 'Malformed workspace reference' });
        }

        // Validate workspace ID is a proper UUID
        const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
        if (!uuidRegex.test(workspaceId)) {
            log.error({ chargeId, workspaceId }, 'Webhook: invalid workspace ID format');
            return res.status(400).json({ error: 'Invalid workspace ID format' });
        }

        const plan = getPlan(targetTier);
        if (!plan) {
            log.error({ chargeId, targetTier }, 'Webhook: invalid tier in reference');
            return res.status(400).json({ error: 'Invalid plan tier in reference' });
        }

        // Verify workspace exists before updating
        const { data: ws, error: wsErr } = await supabaseAdmin
            .from('workspaces')
            .select('id')
            .eq('id', workspaceId)
            .maybeSingle();

        if (wsErr || !ws) {
            log.error({ chargeId, workspaceId }, 'Webhook: workspace not found');
            return res.status(400).json({ error: 'Workspace not found' });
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
// Owner only.
// ============================================================================
router.post('/cancel', requireAuth, requireWorkspace, requireRole('owner'), async (req, res) => {
    try {
        const ws = req.workspace;

        if (ws.subscription_status !== 'active') {
            return res.status(400).json({
                error: 'OnlyActiveCancellable',
                message: t('errors.billing.onlyActiveCancellable', req.locale)
            });
        }

        if (ws.cancel_at_period_end) {
            return res.status(400).json({
                error: 'CancellationPending',
                message: t('errors.billing.cancellationPending', req.locale)
            });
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
            message: t('messages.billing.cancelScheduled', req.locale)
        });
    } catch (err) {
        log.error({ err }, 'Cancel error');
        return res.status(500).json({
            error: 'CancelFailed',
            message: t('errors.billing.cancelFailed', req.locale)
        });
    }
});

// ============================================================================
// POST /api/billing/reactivate — Undo pending cancellation
// Owner only.
// ============================================================================
router.post('/reactivate', requireAuth, requireWorkspace, requireRole('owner'), async (req, res) => {
    try {
        const ws = req.workspace;

        if (!ws.cancel_at_period_end) {
            return res.status(400).json({
                error: 'NotCancelled',
                message: t('errors.billing.notCancelled', req.locale)
            });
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
            message: t('messages.billing.reactivated', req.locale)
        });
    } catch (err) {
        log.error({ err }, 'Reactivate error');
        return res.status(500).json({
            error: 'ReactivateFailed',
            message: t('errors.billing.reactivateFailed', req.locale)
        });
    }
});

// ============================================================================
// GET /api/billing/invoices — Paginated payment history
// ============================================================================
router.get('/invoices', requireAuth, requireWorkspace, async (req, res) => {
    try {
        const page = Math.max(1, parseInt(req.query.page) || 1);
        const limit = Math.min(50, Math.max(1, parseInt(req.query.limit) || 20));
        const offset = (page - 1) * limit;

        const { data: invoices, error, count } = await supabaseAdmin
            .from('invoices')
            .select('*', { count: 'exact' })
            .eq('workspace_id', req.workspace.id)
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
        return res.status(500).json({
            error: 'InvoicesFetchFailed',
            message: t('errors.billing.invoicesFailed', req.locale)
        });
    }
});

module.exports = router;
