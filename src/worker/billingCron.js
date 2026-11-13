'use strict';

const cron = require('node-cron');
const axios = require('axios');
const { supabaseAdmin } = require('../config/supabase');
const { getPlan, cyclePrice, CYCLE_DAYS } = require('../config/plans');
const { logger } = require('../config/logger');
const { auditChange } = require('../lib/audit');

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
            auditChange('workspaces', null, 'UPDATE', { event: 'trial_expired', workspaces: expired.map(w => w.id) }, null, null);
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
            .select('id, email, name, plan_tier, tap_customer_id, cancel_at_period_end, pending_plan_tier, current_period_end, billing_cycle, subscription_status')
            .in('subscription_status', ['active', 'past_due'])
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

    auditChange('workspaces', workspace.id, 'UPDATE', { event: 'cancellation_applied', plan_tier: newTier }, null, workspace.id);
    jobLog.info({ workspaceId: workspace.id, newTier }, 'Workspace canceled/downgraded');
}

// Dunning notice — the owner must know their card failed TODAY, with a link
// that fixes it. The Billing page's Retry-payment button is the fix path.
async function sendDunningEmail(workspace, jobLog, reason) {
    try {
        const nodemailer = require('nodemailer');
        if (!process.env.SMTP_HOST) {
            jobLog.warn({ workspaceId: workspace.id }, 'SMTP not configured — dunning email skipped');
            return;
        }
        const transporter = nodemailer.createTransport({
            host: process.env.SMTP_HOST,
            port: parseInt(process.env.SMTP_PORT, 10) || 587,
            secure: false,
            auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
        });
        const locale = workspace.locale === 'ar' ? 'ar' : 'en';
        const body = locale === 'ar'
            ? `<p>فشل تجديد اشتراك <strong>${workspace.name}</strong> — ${reason}.</p><p>حدّث وسيلة الدفع من صفحة الفوترة ثم اضغط «إعادة محاولة الدفع» لاستعادة النشاط فورًا.</p>`
            : `<p>The subscription for <strong>${workspace.name}</strong> could not be renewed — ${reason}.</p><p>Update the payment method on the Billing page and press "Retry payment" to restore monitoring immediately.</p>`;
        await transporter.sendMail({
            from: process.env.SMTP_FROM || process.env.SMTP_USER,
            to: workspace.email,
            subject: locale === 'ar' ? 'إجراء مطلوب: فشل تجديد الاشتراك' : 'Action required: subscription renewal failed',
            html: `<div style="font-family:Arial,sans-serif;max-width:560px;margin:0 auto">${body}</div>`,
        });
        jobLog.info({ workspaceId: workspace.id }, 'Dunning email sent');
    } catch (err) {
        jobLog.warn({ err, workspaceId: workspace.id }, 'Dunning email failed');
    }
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

            auditChange('workspaces', workspace.id, 'UPDATE', { event: 'renewal_succeeded', charge_id: charge.id, amount: charge.amount, cycle }, null, workspace.id);
            jobLog.info({ workspaceId: workspace.id, chargeId: charge.id }, 'Renewal successful');
        } else {
            // Charge not captured — mark past_due, retry the NEXT daily cycle
            // (the cron query now includes past_due), and tell the owner: a
            // silent dunning state previously had no recovery path at all.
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
                    amount: renewalPrice,
                    currency: plan.currency,
                    status: 'failed',
                    description: `${plan.label} Plan — Renewal failed`,
                    plan_tier: workspace.plan_tier,
                    period_start: new Date(workspace.current_period_end).toISOString(),
                    period_end: new Date(workspace.current_period_end).toISOString()
                });

            auditChange('workspaces', workspace.id, 'UPDATE', { event: 'renewal_failed', charge_id: charge.id, charge_status: charge.status }, null, workspace.id);
            jobLog.warn({ workspaceId: workspace.id, chargeStatus: charge.status }, 'Renewal charge not captured');
            await sendDunningEmail(workspace, jobLog, `charge status ${charge.status}`);
        }
    } catch (err) {
        // Charge API failed — mark past_due
        await supabaseAdmin
            .from('workspaces')
            .update({ subscription_status: 'past_due' })
            .eq('id', workspace.id);

        jobLog.error({ err: err.response?.data || err.message, workspaceId: workspace.id }, 'Renewal charge failed');
        await sendDunningEmail(workspace, jobLog, 'payment processor error');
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
