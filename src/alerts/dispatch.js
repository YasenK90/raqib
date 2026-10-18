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
const { sendDefacementAlert } = require('./whatsapp');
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
        .select('id, name, email, locale, whatsapp_number, alert_prefs')
        .eq('id', workspaceId)
        .maybeSingle();

    if (error) log.error({ err: error, workspaceId }, 'Could not read workspace for alerting');
    return data || null;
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

    const { error } = await supabaseAdmin
        .from('incident_logs')
        .update({
            notified_at: notified ? new Date().toISOString() : null,
            suppressed_reason: notified ? null : reason
        })
        .eq('id', incidentId);

    if (error) log.warn({ err: error, incidentId }, 'Could not record notification outcome');
}

/**
 * Send on each enabled channel, collecting failures instead of raising them.
 *
 * WhatsApp is defacement-only because `sendDefacementAlert` is the only WhatsApp
 * message this product has ever sent — it takes a screenshot and a variance
 * figure. Extending it to downtime is a real improvement and a deliberate
 * non-goal here; changing what an existing channel sends is a behaviour change
 * that belongs with the channel work, not smuggled into a suppression layer.
 */
async function fanOut({ channels, event, workspace, domain, incident, screenshot }) {
    const failures = [];
    let sent = 0;

    if (channels.includes('email') && workspace.email) {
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
    }

    const whatsappApplies = event !== 'resolved'
        && incident.type === 'defacement'
        && channels.includes('whatsapp')
        && !!workspace.whatsapp_number;

    if (whatsappApplies) {
        try {
            await sendDefacementAlert(
                { id: domain.domainId, url: domain.url, workspace_id: workspace.id },
                incident.details?.variance,
                screenshot
            );
            sent += 1;
        } catch (err) {
            log.error({ err, incidentId: incident.id }, 'WhatsApp alert failed');
            failures.push('whatsapp');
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
 * @param {Date} [args.now] — injectable for tests
 * @returns {Promise<{notified: boolean, reason: string, channels: string[], failures: string[]}>}
 */
async function notifyIncident({
    workspaceId, domainId, url, incident, event = 'opened', screenshot, now = new Date()
}) {
    try {
        const workspace = await loadWorkspace(workspaceId);
        if (!workspace) {
            return { notified: false, reason: 'workspace_unavailable', channels: [], failures: [] };
        }

        const [domainPrefs, windows] = await Promise.all([
            loadDomainPrefs(domainId),
            loadWindows(workspaceId, domainId)
        ]);

        const prefs = mergePrefs(workspace.alert_prefs, domainPrefs);
        const verdict = shouldNotify({ incident, prefs, windows, now, event });

        if (!verdict.notify) {
            log.info({
                incidentId: incident.id,
                domainId,
                reason: verdict.reason,
                window: verdict.window?.reason
            }, 'Alert suppressed');

            await recordOutcome(incident.id, { notified: false, reason: verdict.reason });
            return { notified: false, reason: verdict.reason, channels: [], failures: [] };
        }

        // Enabled by preference but nothing to send to. Worth distinguishing from a
        // deliberate suppression: this one is a gap in setup.
        const reachable = verdict.channels.filter(channel =>
            (channel === 'email' && workspace.email) ||
            (channel === 'whatsapp' && workspace.whatsapp_number)
        );

        if (reachable.length === 0) {
            log.warn({ workspaceId, incidentId: incident.id }, 'No alert channel configured');
            await recordOutcome(incident.id, { notified: false, reason: NO_CHANNEL_CONFIGURED });
            return { notified: false, reason: NO_CHANNEL_CONFIGURED, channels: [], failures: [] };
        }

        const { sent, failures } = await fanOut({
            channels: reachable,
            event,
            workspace,
            domain: { domainId, url },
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
