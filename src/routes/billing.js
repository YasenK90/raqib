'use strict';

const express = require('express');
const crypto = require('crypto');
const axios = require('axios');
const { supabaseAdmin } = require('../config/supabase');
const { requireAuth, requireWorkspace, requireRole } = require('../middleware/auth');
const { rateLimiter } = require('../middleware/rateLimiter');
const { PLANS, getPlan, isDowngrade, cyclePrice } = require('../config/plans');
const { logger } = require('../config/logger');
const { auditChange } = require('../lib/audit');
const { t } = require('../i18n');

const log = logger.child({ component: 'billing' });
const router = express.Router();

// Billing mutations are strict rate-limited (5 req/min). /plans is public
// pricing data the landing page can fetch — it takes the standard bucket so
// nobody browsing pricing burns the mutation budget.
// Mutations are strict (5/min); reads and the public plans endpoint are
// standard, so browsing the Billing page or the landing pricing never burns
// the mutation budget.
router.get('/plans', rateLimiter('standard'), (_req, res) => {
    return res.status(200).json({ success: true, plans: PLANS });
});

// ============================================================================
// GET /api/billing/current — Workspace billing state
// ============================================================================
router.get('/current', rateLimiter('standard'), requireAuth, requireWorkspace, async (req, res) => {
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
router.post('/checkout', rateLimiter('strict', 'checkout'), requireAuth, requireWorkspace, requireRole('owner'), async (req, res) => {
    try {
        const { target_tier, billing_cycle } = req.body;
        const cycle = billing_cycle === 'annual' ? 'annual' : 'monthly';

        if (!target_tier || !getPlan(target_tier)) {
            return res.status(400).json({
                error: 'InvalidTargetTier',
                message: t('errors.billing.invalidTargetTier', req.locale)
            });
        }

        const ws = req.workspace;

        if (target_tier === ws.plan_tier && ws.subscription_status !== 'past_due') {
            // Same-tier checkout is the past_due RECOVERY path (the card on
            // file failed; the owner retries with a working one). Outside
            // past_due it's a no-op.
            return res.status(400).json({
                error: 'AlreadyOnPlan',
                message: t('errors.billing.alreadyOnPlan', req.locale)
            });
        }

        const targetPlan = getPlan(target_tier);

        // Downgrade: no charge — schedule for period end
        if (isDowngrade(ws.plan_tier, target_tier)) {
            // The domain limit is enforced only at creation time, so a silent
            // downgrade under a smaller cap would leave the workspace
            // monitoring more domains than it pays for, indefinitely. Name the
            // number and let the operator remove domains first.
            const { count: domainCount } = await supabaseAdmin
                .from('domains')
                .select('id', { count: 'exact', head: true })
                .eq('workspace_id', ws.id);

            if ((domainCount || 0) > targetPlan.max_domains) {
                return res.status(409).json({
                    error: 'DomainsExceedTargetPlan',
                    message: t('errors.billing.downgradeDomainOverLimit', req.locale, {
                        current: domainCount || 0,
                        plan: targetPlan.label,
                        limit: targetPlan.max_domains
                    })
                });
            }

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

        // Upgrade: create Tap charge, crediting the unused fraction of the
        // current cycle (mid-cycle upgrades previously forfeited remaining
        // days). credit = remaining_days / total_days * price already paid for
        // THIS cycle — the workspace's own invoice of the current period is
        // the source of truth; trial/free periods contribute no credit.
        let credit = 0;
        if (ws.subscription_status === 'active' && ws.current_period_start && ws.current_period_end) {
            const totalMs = new Date(ws.current_period_end) - new Date(ws.current_period_start);
            const remainingMs = new Date(ws.current_period_end) - Date.now();
            if (totalMs > 0 && remainingMs > 0) {
                const currentPlan = getPlan(ws.plan_tier);
                const currentCycle = ws.billing_cycle === 'annual' ? 'annual' : 'monthly';
                const currentPaid = cyclePrice(ws.plan_tier, currentCycle);
                if (currentPlan && currentPaid > 0) {
                    credit = Math.round((remainingMs / totalMs) * currentPaid * 100) / 100;
                }
            }
        }
        const chargeAmount = Math.max(0, Math.round((cyclePrice(target_tier, cycle) - credit) * 100) / 100);
        // A credit that fully covers the upgrade still records the period:
        // Tap rejects zero-amount charges, so sub-cent totals charge the
        // minimum and the difference is absorbed by the operator.
        const chargePayload = {
            amount: Math.max(chargeAmount, 0.1),
            currency: targetPlan.currency,
            threeDSecure: true,
            save_card: true,
            description: `Defacement Monitor — ${targetPlan.label} Plan (${cycle})`,
            statement_descriptor: 'MONITOR-SAAS',
            reference: {
                order: `${ws.id}::${target_tier}::${cycle}`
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

        // Record the cycle now so the renewal cron charges the right amount
        // even if the webhook arrives before the customer finishes 3DS.
        const { error: cycleErr } = await supabaseAdmin
            .from('workspaces')
            .update({ billing_cycle: cycle })
            .eq('id', ws.id);
        if (cycleErr) throw cycleErr;

        auditChange('workspaces', ws.id, 'UPDATE', { event: 'checkout_charge_created', charge_id: charge.id, target_tier, cycle, amount: chargePayload.amount }, req.user.id, ws.id);
        log.info({ workspaceId: ws.id, chargeId: charge.id, tier: target_tier, cycle }, 'Checkout charge created');

        return res.status(200).json({
            success: true,
            checkout_url: charge.transaction?.url,
            charge_id: charge.id,
            billing_cycle: cycle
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
router.post('/webhook', rateLimiter('standard', 'billing-webhook'), express.raw({ type: 'application/json' }), async (req, res) => {
    try {
        let event;
        try {
            const raw = Buffer.isBuffer(req.body) ? req.body.toString() : req.body;
            event = typeof raw === 'string' ? JSON.parse(raw) : raw;
        } catch {
            return res.status(400).json({ error: 'Invalid payload' });
        }

        // ── Signature verification ──────────────────────────────────────
        // Tap signs webhooks with hashstring: HMAC-SHA256 over an ordered
        // concatenation of payload fields, keyed with the Secret API Key —
        // NOT over the raw body (verified against Tap's webhook docs; the
        // raw-body HMAC this route used to ship would have rejected every
        // genuine webhook). Both schemes are accepted during the transition;
        // the API charge re-verification below stays the authoritative
        // backstop regardless.
        // Fail closed in production: an unsigned webhook can mint upgrades.
        const verificationKeys = [process.env.TAP_SECRET_KEY, process.env.TAP_WEBHOOK_SECRET].filter(Boolean);
        if (verificationKeys.length) {
            const signature = req.headers['x-tap-signature'] || req.headers['hashstring'] || '';

            const safeEqual = (expected) => signature
                && signature.length === expected.length
                && crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected));

            // Documented hashstring: x_id{id}x_amount{amt}x_currency{cur}
            //   x_gateway_reference{ref.gateway}x_payment_reference{ref.payment}
            //   x_status{status}x_created{transaction.created}
            // Amount is formatted to the currency's standard decimals.
            const decimals = ['KWD', 'BHD', 'OMR', 'JOD'].includes(event.currency) ? 3 : 2;
            const amountStr = Number(event.amount).toFixed(decimals);
            const hashstring = `x_id${event.id}x_amount${amountStr}x_currency${event.currency}` +
                `x_gateway_reference${event.reference?.gateway ?? ''}` +
                `x_payment_reference${event.reference?.payment ?? ''}` +
                `x_status${event.status}x_created${event.transaction?.created ?? ''}`;

            const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.from(req.body);

            const verified = verificationKeys.some((key) => {
                const hashstringExpected = crypto.createHmac('sha256', key).update(hashstring).digest('hex');
                if (safeEqual(hashstringExpected)) return true;
                // Transitional: the raw-body scheme this route historically used.
                const rawExpected = crypto.createHmac('sha256', key).update(rawBody).digest('hex');
                return safeEqual(rawExpected);
            });

            if (!verified) {
                log.warn({ signature: String(signature).slice(0, 8) + '...' }, 'Webhook: invalid signature');
                return res.status(401).json({ error: 'Invalid webhook signature' });
            }
        } else if (process.env.NODE_ENV === 'production') {
            log.error('TAP_SECRET_KEY not set in production — rejecting webhook (fail closed)');
            return res.status(503).json({ error: 'Webhook verification not configured' });
        } else {
            log.warn('TAP_SECRET_KEY not set — webhook signature verification disabled (non-production)');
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
        // Cycles ride the reference: 'monthly' (legacy charges) or 'annual'.
        const cycle = parts[2] === 'annual' ? 'annual' : 'monthly';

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
        periodEnd.setDate(periodEnd.getDate() + (cycle === 'annual' ? 365 : 30));

        // Update workspace
        const { error: updateErr } = await supabaseAdmin
            .from('workspaces')
            .update({
                subscription_status: 'active',
                plan_tier: targetTier,
                billing_cycle: cycle,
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
                description: `${plan.label} Plan — ${cycle === 'annual' ? 'Annual' : 'Monthly'}`,
                plan_tier: targetTier,
                period_start: now.toISOString(),
                period_end: periodEnd.toISOString(),
                paid_at: now.toISOString(),
                receipt_url: verified.receipt?.url || null
            });

        if (invoiceErr) {
            // A concurrent delivery of the same charge can lose the insert race
            // against the tap_charge_id unique index — that is the idempotency
            // guarantee working, not a failure. Anything else is real.
            if (invoiceErr.code === '23505') {
                log.info({ chargeId }, 'Webhook: invoice already recorded (concurrent delivery)');
            } else {
                log.error({ err: invoiceErr, workspaceId }, 'Webhook: invoice insert failed');
                // Non-fatal — workspace is already updated
            }
        }

        auditChange('workspaces', workspaceId, 'UPDATE', { event: 'subscription_activated', charge_id: chargeId, plan_tier: targetTier, billing_cycle: cycle }, null, workspaceId);
        log.info({ workspaceId, chargeId, tier: targetTier, cycle }, 'Workspace activated via webhook');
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
router.post('/cancel', rateLimiter('strict', 'cancel'), requireAuth, requireWorkspace, requireRole('owner'), async (req, res) => {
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

        auditChange('workspaces', ws.id, 'UPDATE', { event: 'cancel_scheduled' }, req.user.id, ws.id);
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
router.post('/reactivate', rateLimiter('strict', 'reactivate'), requireAuth, requireWorkspace, requireRole('owner'), async (req, res) => {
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

        auditChange('workspaces', ws.id, 'UPDATE', { event: 'cancel_reversed' }, req.user.id, ws.id);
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
router.get('/invoices', rateLimiter('standard'), requireAuth, requireWorkspace, async (req, res) => {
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
