'use strict';

// ============================================================================
// Escalation sweep
// ----------------------------------------------------------------------------
// Closes the last tracked gap in the alerting story: an incident nobody has
// acknowledged sat silent forever after its first alert. On a cron, this sweep
// finds open, unacknowledged incidents that have been sitting past the
// threshold and re-fires the alert through the same dispatcher — so maintenance
// windows, quiet hours and per-channel preferences apply exactly as they do to
// a first alert. Levels are capped: after N re-fires the incident stays open
// and the sweep goes quiet, because an alert that repeats forever gets muted.
//
// Acknowledged incidents never escalate — acknowledging is precisely the
// "someone is on it" signal. Defacement-accept or baseline-reset resolves
// them, which ends escalation the same way.
//
// Re-notification goes to email only: the WhatsApp defacement message is a
// screenshot-first alert, and re-firing it without fresh evidence would either
// fail (no buffer to upload) or mislead (old picture, new send). The email
// carries the dashboard CTA.
// ============================================================================

const cron = require('node-cron');
const { supabaseAdmin } = require('../config/supabase');
const { notifyIncident, NO_CHANNEL_CONFIGURED } = require('../alerts/dispatch');
const { logger } = require('../config/logger');

const log = logger.child({ component: 'escalation' });

// ssl_warning is deliberately absent: it is a medium-severity heads-up, and
// paging an operator repeatedly about a certificate 13 days out is noise.
// Everything else that alerts — including the DNS/WHOIS/registration detectors,
// whose acceptance is exactly the acknowledgement this sweep waits for — is in.
const ESCALATION_TYPES = [
    'downtime', 'defacement', 'ssl_expiry', 'dns_change', 'domain_expiry', 'whois_change', 'vulnerable_stack'
];
const AFTER_MINUTES = parseInt(process.env.ESCALATION_AFTER_MINUTES, 10) || 30;
const MAX_LEVELS = parseInt(process.env.ESCALATION_MAX_LEVELS, 10) || 3;
const CRON = process.env.ESCALATION_CHECK_CRON || '*/5 * * * *';
const BATCH = 100;

/**
 * Re-notify open, unacknowledged incidents past their escalation threshold.
 *
 * @param {Date} [now] — injectable for tests
 * @returns {Promise<{escalated: number, candidates: number}>}
 */
async function runEscalationSweep(now = new Date()) {
    const cutoff = new Date(now.getTime() - AFTER_MINUTES * 60000).toISOString();

    // Level 0 escalates on `created_at`; anything higher escalates on
    // `last_escalated_at` — each level gets one send, AFTER_MINUTES apart.
    const { data: candidates, error } = await supabaseAdmin
        .from('incident_logs')
        .select(`
            id,
            workspace_id,
            domain_id,
            type,
            severity,
            details,
            escalation_level,
            domain:domains ( url ),
            workspace:workspaces!inner ( subscription_status )
        `)
        .eq('status', 'open')
        .in('type', ESCALATION_TYPES)
        .lt('escalation_level', MAX_LEVELS)
        .in('workspace.subscription_status', ['trialing', 'active'])
        .or(`and(created_at.lt.${cutoff},last_escalated_at.is.null),last_escalated_at.lt.${cutoff}`)
        .order('created_at', { ascending: true })
        .limit(BATCH);

    if (error) {
        log.error({ err: error }, 'Escalation sweep query failed');
        return { escalated: 0, candidates: 0, error: error.message };
    }

    if (!candidates || candidates.length === 0) {
        return { escalated: 0, candidates: 0 };
    }

    log.info({ count: candidates.length }, 'Incidents due for escalation');

    let escalated = 0;
    for (const incident of candidates) {
        const nextLevel = (incident.escalation_level || 0) + 1;

        // Claim first, send second: the level update is conditional on the
        // level still being what the query saw, so an overlapping sweep (a
        // slow SMTP run can outlive the 5-minute cron) cannot fire the same
        // level twice. Losing the claim means the other sweep owns it.
        const { data: claimed, error: claimErr } = await supabaseAdmin
            .from('incident_logs')
            .update({ escalation_level: nextLevel, last_escalated_at: now.toISOString() })
            .eq('id', incident.id)
            .eq('escalation_level', incident.escalation_level || 0)
            .select('id');

        if (claimErr) {
            log.error({ err: claimErr, incidentId: incident.id }, 'Escalation claim failed');
            continue;
        }
        if (!claimed || claimed.length === 0) continue;

        const dispatched = await notifyIncident({
            workspaceId: incident.workspace_id,
            domainId: incident.domain_id,
            url: incident.domain?.url,
            // Email only — see the module note on the WhatsApp channel.
            channels: ['email'],
            incident: {
                id: incident.id,
                type: incident.type,
                severity: incident.severity,
                status: 'open',
                details: {
                    ...(incident.details || {}),
                    escalation_level: nextLevel
                }
            },
            now
        });

        if (!dispatched.notified) {
            if (dispatched.reason === NO_CHANNEL_CONFIGURED) {
                // Terminal, not transient: no amount of retrying will produce a
                // channel. The level was already claimed — leave it advanced
                // and stop retrying this incident every five minutes.
                escalated += 1;
                log.warn({
                    incidentId: incident.id,
                    level: nextLevel,
                    reason: dispatched.reason
                }, 'Escalation skipped — no channel configured (level consumed)');
                continue;
            }
            // Suppressed (window, quiet hours) or every channel failed. Release
            // the claim — the next sweep retries, and the dispatcher has
            // already recorded why nothing went out.
            await supabaseAdmin
                .from('incident_logs')
                .update({ escalation_level: incident.escalation_level || 0, last_escalated_at: null })
                .eq('id', incident.id);
            log.info({
                incidentId: incident.id,
                level: nextLevel,
                reason: dispatched.reason
            }, 'Escalation attempt did not send — claim released');
            continue;
        }

        escalated += 1;
        log.warn({
            incidentId: incident.id,
            domainId: incident.domain_id,
            type: incident.type,
            level: nextLevel,
            max: MAX_LEVELS
        }, 'Incident escalated');
    }

    return { escalated, candidates: candidates.length };
}

/** Start the cron. The worker process owns it, like the scheduler. */
function startEscalationSweep() {
    if (process.env.ESCALATION_ENABLED === 'false') {
        log.info('Escalation disabled (ESCALATION_ENABLED=false)');
        return null;
    }

    log.info({ cron: CRON, afterMinutes: AFTER_MINUTES, maxLevels: MAX_LEVELS }, 'Starting escalation sweep');
    // Run once on boot, then on schedule — an incident that went unacknowledged
    // while the worker was down should not wait out the full first interval.
    runEscalationSweep().catch(err => log.error({ err }, 'Boot escalation sweep failed'));

    return cron.schedule(CRON, () => {
        runEscalationSweep().catch(err => log.error({ err }, 'Escalation sweep failed'));
    }, { timezone: 'Asia/Dubai' });
}

module.exports = { runEscalationSweep, startEscalationSweep, ESCALATION_TYPES };
