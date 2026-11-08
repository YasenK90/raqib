'use strict';

const cron = require('node-cron');
const axios = require('axios');
const { supabaseAdmin } = require('../config/supabase');
const { getPlan, cyclePrice, CYCLE_DAYS } = require('../config/plans');
const { logger } = require('../config/logger');

const log = logger.child({ component: 'billingCron' });

// ============================================================================
// 1. Trial Expiry — runs hourly
//    Flips trialing workspaces past their trial_ends_at to past_due
// ============================================================================
async function expireTrials() {
    const jobLog = log.child({ job: 'expireTrials' });
    try {
        const now = new Date().toISOString();

        const { data: expired, error } = await supabaseAdmin
            .from('workspaces')
            .update({ subscription_status: 'past_due' })
            .eq('subscription_status', 'trialing')
            .lte('trial_ends_at', now)
            .select('id, email');

        if (error) {
            jobLog.error({ err: error }, 'Failed to expire trials');
            return;
        }

        if (expired && expired.length > 0) {
            jobLog.info({ count: expired.length, ids: expired.map(w => w.id) }, 'Trials expired');
        } else {
            jobLog.debug('No trials to expire');
        }
    } catch (err) {
        jobLog.error({ err }, 'Trial expiry job failed');
    }
}

// ============================================================================
// 2. Renewal / Period End — runs daily at 3 AM Dubai time
//    For workspaces whose current_period_end has passed:
//    - If cancel_at_period_end: cancel and apply pending downgrade
//    - Otherwise: attempt auto-renewal via saved card
// ============================================================================
async function processRenewals() {
    const jobLog = log.child({ job: 'processRenewals' });
    try {
        const now = new Date().toISOString();

        const { data: workspaces, error } = await supabaseAdmin
            .from('workspaces')
            .select('id, email, name, plan_tier, tap_customer_id, cancel_at_period_end, pending_plan_tier, current_period_end, billing_cycle')
            .eq('subscription_status', 'active')
            .lte('current_period_end', now);

        if (error) {
            jobLog.error({ err: error }, 'Failed to fetch workspaces for renewal');
            return;
        }

        if (!workspaces || workspaces.length === 0) {
            jobLog.debug('No workspaces due for renewal');
            return;
        }

        jobLog.info({ count: workspaces.length }, 'Processing renewals');

        for (const workspace of workspaces) {
            try {
                if (workspace.cancel_at_period_end) {
                    await handleCancellation(workspace, jobLog);
                } else {
                    await handleRenewal(workspace, jobLog);
                }
            } catch (err) {
                jobLog.error({ err, workspaceId: workspace.id }, 'Failed to process workspace renewal');
            }
        }
    } catch (err) {
        jobLog.error({ err }, 'Renewal job failed');
    }
}

async function handleCancellation(workspace, jobLog) {
    const newTier = workspace.pending_plan_tier || 'starter';
    const plan = getPlan(newTier);

    // The checkout route blocks downgrades below the current domain count, so
    // landing here with an over-limit workspace means the plan moved some other
    // way (admin patch, seed). Log loudly — monitoring outlives its plan tier.
    const { count: domainCount } = await supabaseAdmin
        .from('domains')
        .select('id', { count: 'exact', head: true })
        .eq('workspace_id', workspace.id);
    if ((domainCount || 0) > plan.max_domains) {
        jobLog.warn({
            workspaceId: workspace.id,
            domains: domainCount,
            newMax: plan.max_domains
        }, 'Downgraded below current domain count — excess domains stay monitored');
    }

    const { error } = await supabaseAdmin
        .from('workspaces')
        .update({
            subscription_status: newTier === 'starter' ? 'canceled' : 'active',
            plan_tier: newTier,
            max_domains: plan.max_domains,
            cancel_at_period_end: false,
            pending_plan_tier: null,
            current_period_start: null,
            current_period_end: null
        })
        .eq('id', workspace.id);

    if (error) {
        jobLog.error({ err: error, workspaceId: workspace.id }, 'Cancellation update failed');
        return;
    }

    jobLog.info({ workspaceId: workspace.id, newTier }, 'Workspace canceled/downgraded');
}

async function handleRenewal(workspace, jobLog) {
    if (!workspace.tap_customer_id) {
        // No saved card — mark past_due
        await supabaseAdmin
            .from('workspaces')
            .update({ subscription_status: 'past_due' })
            .eq('id', workspace.id);

        jobLog.warn({ workspaceId: workspace.id }, 'No saved card, set to past_due');
        return;
    }

    const plan = getPlan(workspace.plan_tier);
    if (!plan || plan.price === 0) return;

    // Cycle-aware: an annual workspace renews at the annual price and the
    // annual cadence. Legacy rows without billing_cycle default to monthly
    // via CYCLE_DAYS lookup.
    const cycle = workspace.billing_cycle === 'annual' ? 'annual' : 'monthly';
    const renewalPrice = cyclePrice(workspace.plan_tier, cycle);
    const renewalDays = CYCLE_DAYS[cycle] || 30;

    try {
        // Create charge using saved customer
        const { data: charge } = await axios.post(
            'https://api.tap.company/v2/charges',
            {
                amount: renewalPrice,
                currency: plan.currency,
                threeDSecure: false,
                save_card: false,
                description: `Defacement Monitor — ${plan.label} Plan (Auto-renewal, ${cycle})`,
                statement_descriptor: 'MONITOR-SAAS',
                reference: { order: `${workspace.id}::${workspace.plan_tier}::${cycle}` },
                receipt: { email: true, sms: true },
                customer: { id: workspace.tap_customer_id },
                source: { id: 'src_all' }
            },
            {
                headers: {
                    Authorization: `Bearer ${process.env.TAP_SECRET_KEY}`,
                    'Content-Type': 'application/json'
                },
                timeout: 15000
            }
        );

        if (charge.status === 'CAPTURED') {
            const now = new Date();
            const periodEnd = new Date(now);
            periodEnd.setDate(periodEnd.getDate() + renewalDays);

            await supabaseAdmin
                .from('workspaces')
                .update({
                    current_period_start: now.toISOString(),
                    current_period_end: periodEnd.toISOString()
                })
                .eq('id', workspace.id);

            // Insert invoice
            await supabaseAdmin
                .from('invoices')
                .insert({
                    workspace_id: workspace.id,
                    tap_charge_id: charge.id,
                    amount: charge.amount,
                    currency: charge.currency || 'USD',
                    status: 'paid',
                    description: `${plan.label} Plan — Auto-renewal`,
                    plan_tier: workspace.plan_tier,
                    period_start: now.toISOString(),
                    period_end: periodEnd.toISOString(),
                    paid_at: now.toISOString(),
                    receipt_url: charge.receipt?.url || null
                });

            jobLog.info({ workspaceId: workspace.id, chargeId: charge.id }, 'Renewal successful');
        } else {
            // Charge not captured — mark past_due
            await supabaseAdmin
                .from('workspaces')
                .update({ subscription_status: 'past_due' })
                .eq('id', workspace.id);

            // Record failed invoice
            await supabaseAdmin
                .from('invoices')
                .insert({
                    workspace_id: workspace.id,
                    tap_charge_id: charge.id,
                    amount: plan.price,
                    currency: plan.currency,
                    status: 'failed',
                    description: `${plan.label} Plan — Renewal failed`,
                    plan_tier: workspace.plan_tier,
                    period_start: new Date(workspace.current_period_end).toISOString(),
                    period_end: new Date(workspace.current_period_end).toISOString()
                });

            jobLog.warn({ workspaceId: workspace.id, chargeStatus: charge.status }, 'Renewal charge not captured');
        }
    } catch (err) {
        // Charge API failed — mark past_due
        await supabaseAdmin
            .from('workspaces')
            .update({ subscription_status: 'past_due' })
            .eq('id', workspace.id);

        jobLog.error({ err: err.response?.data || err.message, workspaceId: workspace.id }, 'Renewal charge failed');
    }
}

// ============================================================================
// Start both cron jobs
// ============================================================================
function startBillingCrons() {
    log.info('Starting billing cron jobs');

    // Trial expiry — every hour at :15
    cron.schedule('15 * * * *', expireTrials, {
        timezone: 'Asia/Dubai'
    });

    // Renewal / period end — daily at 3:00 AM Dubai time
    cron.schedule('0 3 * * *', processRenewals, {
        timezone: 'Asia/Dubai'
    });

    log.info('Billing crons scheduled (trial expiry: hourly, renewals: daily 3AM Dubai)');
}

module.exports = { startBillingCrons, expireTrials, processRenewals };
