'use strict';

// ============================================================================
// Alert dispatch
// ----------------------------------------------------------------------------
// The single place an alert leaves the system.
//
// Before this, the worker called transports directly from four separate places,
// each with its own try/catch and its own idea of when to fire. That was survivable
// while there was one detector and no preferences, but it means every new channel
// or rule has to be added four times and any one omission silently bypasses it.
// Routing everything through here makes suppression a property of the system rather
// than a habit of the caller — and makes sub-project 3 (Slack, Telegram) an
// addition to `fanOut` rather than a fifth copy of the fan-out.
//
// Two guarantees:
//
//   * Never throws. A transport outage must not fail a domain check that already
//     succeeded, so failures are collected and reported, not raised.
//   * Always records the outcome on the incident — `notified_at` when it sent,
//     `suppressed_reason` when it deliberately did not. A silence with no recorded
//     reason is indistinguishable from a bug.
// ============================================================================

const { supabaseAdmin } = require('../config/supabase');
const { sendIncidentEmail, sendRecoveryEmail } = require('./incidentEmail');
const { sendDefacementAlert, sendTextIncidentAlert, sendTemplateAlert } = require('./whatsapp');
const { sendSlackIncidentAlert, sendSlackRecoveryAlert } = require('./slack');
const { sendTelegramIncidentAlert, sendTelegramRecoveryAlert } = require('./telegram');
const { sendWebhookAlert } = require('./webhook');
const { withOnCallRouting } = require('../lib/oncall');
const { signUnsubscribe } = require('../lib/subscribeLinks');
const observability = require('../config/observability');
const { shouldNotify, mergePrefs, SUPPRESSION } = require('./notificationPolicy');
const { logger } = require('../config/logger');

const log = logger.child({ component: 'alert-dispatch' });

// Distinct from the policy's reasons: this one is a configuration gap, not a
// deliberate choice, and an operator seeing it should go and fill something in.
const NO_CHANNEL_CONFIGURED = 'no_channel_configured';

async function loadWorkspace(workspaceId) {
    const { data, error } = await supabaseAdmin
        .from('workspaces')
        // locale drives the language of every alert; alert_prefs drives whether
        // there is one at all.
        .select('id, name, email, locale, whatsapp_number, slack_webhook_url, telegram_chat_id, webhook_url, alert_prefs')
        .eq('id', workspaceId)
        .maybeSingle();

    if (error) log.error({ err: error, workspaceId }, 'Could not read workspace for alerting');
    return data || null;
}

/** The workspace email is also the signup email — its auth user id. */
async function workspaceEmail(workspaceId) {
    const { data } = await supabaseAdmin
        .from('workspaces')
        .select('email')
        .eq('id', workspaceId)
        .maybeSingle();
    return data?.email || '';
}

async function loadDomainPrefs(domainId) {
    const { data, error } = await supabaseAdmin
        .from('domains')
        .select('alert_prefs')
        .eq('id', domainId)
        .maybeSingle();

    if (error) log.warn({ err: error, domainId }, 'Could not read domain alert preferences');
    return data?.alert_prefs || null;
}

/**
 * Windows for this domain: the domain's own, plus workspace-wide ones.
 *
 * Fetched rather than filtered in memory because a workspace can accumulate many
 * windows over time and only a handful ever apply to one domain.
 */
async function loadWindows(workspaceId, domainId) {
    const { data, error } = await supabaseAdmin
        .from('maintenance_windows')
        .select('recurrence, starts_at, ends_at, start_time, end_time, days_of_week, timezone, is_active, reason, domain_id')
        .eq('workspace_id', workspaceId)
        .eq('is_active', true)
        .or(`domain_id.is.null,domain_id.eq.${domainId}`);

    if (error) {
        // Failing open on a read error is the right trade: a missed alert is worse
        // than an alert during a window the operator will recognise.
        log.error({ err: error, workspaceId }, 'Could not read maintenance windows — not suppressing');
        return [];
    }

    return data || [];
}

/** Record what happened, so a silence can be explained rather than guessed at. */
async function recordOutcome(incidentId, { notified, reason }) {
    if (!incidentId) return;

    // notified_at only ever moves forward: a later suppressed attempt (window,
    // quiet hours) must not erase the receipt of the original alert.
    const patch = notified
        ? { notified_at: new Date().toISOString(), suppressed_reason: null }
        : { suppressed_reason: reason };

    const { error } = await supabaseAdmin
        .from('incident_logs')
        .update(patch)
        .eq('id', incidentId);

    if (error) log.warn({ err: error, incidentId }, 'Could not record notification outcome');
}

/** Alert-outcome counter (Prometheus) — no-op when metrics are off. */
function countAlert(channel, outcome) {
    observability.inc('sentinel_alerts_total', 'Alert dispatch outcomes', { channel, outcome });
}

/**
 * Send on each enabled channel, collecting failures instead of raising them.
 *
 * WhatsApp now serves every incident type: defacement keeps the
 * screenshot-first image message (falling back to text only if no capture is
 * attached), everything else sends a plain text alert with the same fields the
 * email renders. Recoveries stay email-only — a recovery is a receipt, not an
 * alarm, and the recovery email already exists for it.
 */
/** One-click unsubscribe URL for a subscriber's email footer. */
function buildUnsubscribeUrl(slug, subscriberId) {
    const sig = signUnsubscribe(subscriberId);
    if (!sig) return null;
    const base = process.env.FRONTEND_URL || '';
    return `${base}/status/${slug}/unsubscribe?sid=${subscriberId}&sig=${sig}`;
}

async function fanOut({ channels, event, workspace, domain, incident, screenshot, subscriberEmails = [], subscriberWhatsapps = [], statusPageSlug = null, subscribers = [] }) {
    const failures = [];
    let sent = 0;

    if (channels.includes('email') && workspace.email && workspace.email_confirmed !== false) {
        try {
            if (event === 'resolved') {
                await sendRecoveryEmail(workspace, domain, { type: incident.type });
            } else {
                await sendIncidentEmail(workspace, domain, {
                    type: incident.type,
                    severity: incident.severity,
                    details: incident.details || {},
                    screenshot_url: null
                });
            }
            sent += 1;
        } catch (err) {
            log.error({ err, incidentId: incident.id }, 'Email alert failed');
            failures.push('email');
        }

        // Status-page subscribers: one copy each, plain template (public
        // surface, not the white-labeled client email).
        // Per-recipient one-click unsubscribe (subscribeLinks.js): the raw
        // token cannot be rebuilt from storage, so the footer link signs the
        // subscriber id instead. Without a signing key the link is omitted.
        const subscriberRows = subscribers.filter(s => subscriberEmails.includes(s.email));
        for (const email of subscriberEmails) {
            if (email === workspace.email) continue;
            try {
                const publicCopy = { ...workspace, email };
                const row = subscriberRows.find(r => r.email === email);
                const unsubscribeUrl = (row && statusPageSlug)
                    ? buildUnsubscribeUrl(statusPageSlug, row.id)
                    : null;
                const mailOpts = unsubscribeUrl ? { unsubscribeUrl } : {};
                if (event === 'resolved') {
                    await sendRecoveryEmail(publicCopy, domain, { type: incident.type }, mailOpts);
                } else {
                    await sendIncidentEmail(publicCopy, domain, {
                        type: incident.type,
                        severity: incident.severity,
                        details: incident.details || {},
                        screenshot_url: null
                    }, mailOpts);
                }
                sent += 1;
            } catch (err) {
                log.error({ err, incidentId: incident.id, channel: 'status-subscriber' }, 'Subscriber email failed');
            }
        }

        // On-call: the on-duty member's personal address gets its own copy
        // (skipped when it IS the workspace address — one inbox, one send).
        if (workspace.on_call?.email && workspace.on_call.email !== workspace.email) {
            try {
                const personal = { ...workspace, email: workspace.on_call.email };
                if (event === 'resolved') {
                    await sendRecoveryEmail(personal, domain, { type: incident.type });
                } else {
                    await sendIncidentEmail(personal, domain, {
                        type: incident.type,
                        severity: incident.severity,
                        details: incident.details || {},
                        screenshot_url: null
                    });
                }
                sent += 1;
            } catch (err) {
                log.error({ err, incidentId: incident.id, channel: 'email-oncall' }, 'On-call email failed');
            }
        }
    }

    const whatsappApplies = event !== 'resolved'
        && channels.includes('whatsapp')
        && !!(workspace.whatsapp_number || workspace.on_call?.whatsapp_number
            || subscriberWhatsapps.length > 0);

    if (whatsappApplies) {
        // Recipients: the workspace's shared number, plus the on-call person's
        // own number when set and different. Defacement keeps the
        // screenshot-first message; the on-call copy uses text (no fresh
        // capture per recipient).
        const recipients = [...new Set(
            [workspace.whatsapp_number, workspace.on_call?.whatsapp_number].filter(Boolean)
        )];

        for (const to of recipients) {
            try {
                const personal = { ...workspace, whatsapp_number: to };
                if (incident.type === 'defacement' && screenshot) {
                    await sendDefacementAlert(
                        { id: domain.domainId, url: domain.url, workspace_id: workspace.id },
                        incident.details?.variance,
                        screenshot
                    );
                } else {
                    await sendTextIncidentAlert(
                        { url: domain.url },
                        { type: incident.type, severity: incident.severity, details: incident.details || {} },
                        personal
                    );
                }
                sent += 1;
            } catch (err) {
                log.error({ err, incidentId: incident.id, channel: 'whatsapp', to }, 'WhatsApp alert failed');
                failures.push('whatsapp');
            }
        }

        // Status-page subscribers chose WhatsApp as an extra channel. Their
        // copy is business-initiated (outside any 24h window), so it must use
        // the approved template — and defacement sends the same text-only
        // template: no per-subscriber capture re-send.
        for (const to of subscriberWhatsapps) {
            if (recipients.includes(to)) continue;
            try {
                await sendTemplateAlert(to, [
                    workspace.name || '',
                    domain.url,
                    incident.type,
                    incident.severity,
                ]);
                sent += 1;
            } catch (err) {
                log.error({ err, incidentId: incident.id, channel: 'whatsapp-subscriber', to }, 'Subscriber WhatsApp failed');
            }
        }
    }

    // Slack and Telegram are text channels like the WhatsApp text branch: the
    // shared composer renders the same fields in the workspace's language.
    // Recoveries follow the email's receipt-not-alarm rule.
    const textChannelTargets = [
        ['slack', 'slack_webhook_url', sendSlackIncidentAlert, sendSlackRecoveryAlert],
        ['telegram', 'telegram_chat_id', sendTelegramIncidentAlert, sendTelegramRecoveryAlert],
    ];

    for (const [channel, destination, sendIncident, sendRecovery] of textChannelTargets) {
        const applies = channels.includes(channel) && !!workspace[destination];

        if (applies) {
            try {
                if (event === 'resolved') {
                    await sendRecovery(domain, incident, workspace);
                } else {
                    await sendIncident(
                        { url: domain.url },
                        { type: incident.type, severity: incident.severity, details: incident.details || {} },
                        workspace
                    );
                }
                sent += 1;
            } catch (err) {
                log.error({ err, incidentId: incident.id, channel }, 'Text-channel alert failed');
                failures.push(channel);
            }
        }
    }

    // Webhook is its own shape (JSON envelope rather than text) and covers
    // both events in one call — the envelope carries event and status itself.
    if (channels.includes('webhook') && !!workspace.webhook_url) {
        try {
            await sendWebhookAlert({ event, domain, incident, workspace });
            sent += 1;
        } catch (err) {
            log.error({ err, incidentId: incident.id, channel: 'webhook' }, 'Webhook alert failed');
            failures.push('webhook');
        }
    }

    return { sent, failures };
}

/**
 * Decide, send, and record.
 *
 * @param {Object} args
 * @param {string} args.workspaceId
 * @param {string} args.domainId
 * @param {string} args.url
 * @param {Object} args.incident — { id, type, severity, status, details }
 * @param {'opened'|'resolved'} [args.event='opened']
 * @param {Buffer} [args.screenshot] — for the WhatsApp defacement message
 * @param {string[]} [args.channels] — optional constraint (e.g. the escalation
 *   sweep's email-only re-fires); intersected with policy-approved channels
 * @param {Date} [args.now] — injectable for tests
 * @returns {Promise<{notified: boolean, reason: string, channels: string[], failures: string[]}>}
 */
async function notifyIncident({
    workspaceId, domainId, url, incident, event = 'opened', screenshot, channels = null, now = new Date()
}) {
    try {
        const [workspace, scheduleRes, ownerRes] = await Promise.all([
            loadWorkspace(workspaceId),
            supabaseAdmin
                .from('oncall_schedules')
                .select('enabled, members, starts_at')
                .eq('workspace_id', workspaceId)
                .maybeSingle(),
            // Email verification gate: the workspace email is the alert
            // recipient, so it must be proven before the email channel uses
            // it. Other channels still fire. Lookup errors fail open (a
            // transient Supabase blip must not mute alerts); an explicit
            // unconfirmed date fails closed.
            supabaseAdmin.auth.admin.getUserByEmail(workspaceEmail(workspaceId)).then(
                (r) => r.data?.user?.email_confirmed_at != null,
                () => true
            ),
        ]);
        if (!workspace) {
            return { notified: false, reason: 'workspace_unavailable', channels: [], failures: [] };
        }
        workspace.email_confirmed = ownerRes;
        // On-call routing: the on-duty member's personal channels join the
        // dispatch. The workspace channels still fire — enabling a schedule
        // widens who hears, never narrows.
        const routed = withOnCallRouting({
            workspace, schedule: scheduleRes.data, now,
        });

        const [domainPrefs, windows, statusPageRes] = await Promise.all([
            loadDomainPrefs(domainId),
            loadWindows(workspaceId, domainId),
            // Status-page subscribers receive incident copies (public email
            // addresses — bound to 50 to keep a page's send count sane).
            supabaseAdmin
                .from('status_pages')
                .select('id, slug, status_page_subscribers ( id, email, whatsapp_number )')
                .eq('workspace_id', workspaceId)
                .eq('published', true)
                // Double opt-in (migration 21): confirmed, not unsubscribed.
                .eq('status_page_subscribers.confirmed_at', 'not.null')
                .eq('status_page_subscribers.unsubscribed_at', 'null')
                .maybeSingle(),
        ]);
        const subscribers = (statusPageRes?.data?.status_page_subscribers || []);
        const subscriberEmails = subscribers.map(s => s.email).slice(0, 50);
        const statusPageSlug = statusPageRes?.data?.slug || null;
        // WhatsApp subscribers: confirmed rows carrying a number, deduped,
        // same 50-send ceiling as the email roster.
        const subscriberWhatsapps = [...new Set(subscribers
            .map(s => s.whatsapp_number)
            .filter(Boolean))]
            .slice(0, 50);

        const prefs = mergePrefs(routed.alert_prefs, domainPrefs);
        const verdict = shouldNotify({ incident, prefs, windows, now, event });

        if (!verdict.notify) {
            log.info({
                incidentId: incident.id,
                domainId,
                reason: verdict.reason,
                window: verdict.window?.reason
            }, 'Alert suppressed');

            countAlert('policy', `suppressed:${verdict.reason}`);
            await recordOutcome(incident.id, { notified: false, reason: verdict.reason });
            return { notified: false, reason: verdict.reason, channels: [], failures: [] };
        }

        // Enabled by preference but nothing to send to. Worth distinguishing from a
        // deliberate suppression: this one is a gap in setup. A caller-supplied
        // channel constraint (escalation's email-only rule) narrows this further.
        // A channel is reachable only when the destination AND its credentials
        // exist. The transports no-op silently when env credentials are
        // missing — counting that as "sent" would stamp notified_at on an
        // alert that never left the building.
        const reachable = verdict.channels.filter(channel =>
            (channels === null || channels.includes(channel)) &&
            ((channel === 'email' && (routed.email || routed.on_call?.email)) ||
             (channel === 'whatsapp' && (routed.whatsapp_number || routed.on_call?.whatsapp_number
                || subscriberWhatsapps.length > 0)
                && process.env.WHATSAPP_PHONE_NUMBER_ID && process.env.WHATSAPP_ACCESS_TOKEN) ||
             (channel === 'slack' && routed.slack_webhook_url) ||
             (channel === 'telegram' && routed.telegram_chat_id && process.env.TELEGRAM_BOT_TOKEN) ||
             (channel === 'webhook' && routed.webhook_url))
        );

        if (reachable.length === 0) {
            log.warn({ workspaceId, incidentId: incident.id }, 'No alert channel configured');
            await recordOutcome(incident.id, { notified: false, reason: NO_CHANNEL_CONFIGURED });
            return { notified: false, reason: NO_CHANNEL_CONFIGURED, channels: [], failures: [] };
        }

        const { sent, failures } = await fanOut({
            channels: reachable,
            event,
            workspace: routed,
            domain: { domainId, url },
            subscriberEmails,
            subscriberWhatsapps,
            statusPageSlug,
            subscribers,
            incident,
            screenshot
        });

        const notified = sent > 0;
        await recordOutcome(incident.id, { notified, reason: notified ? null : 'all_channels_failed' });

        log.info({ incidentId: incident.id, event, channels: reachable, sent, failures }, 'Alert dispatched');

        return {
            notified,
            reason: notified ? SUPPRESSION.OK : 'all_channels_failed',
            channels: reachable,
            failures
        };
    } catch (err) {
        // Never throw: the caller is a domain check that has already done its job.
        log.error({ err, workspaceId, domainId }, 'Alert dispatch threw');
        return { notified: false, reason: 'dispatch_error', channels: [], failures: [] };
    }
}

module.exports = { notifyIncident, NO_CHANNEL_CONFIGURED };
