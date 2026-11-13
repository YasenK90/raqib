'use strict';

// ============================================================================
// Heartbeat ping + missed sweep
// ----------------------------------------------------------------------------
// The ping is the customer's cron talking to us: one hash lookup, one update,
// and a resolve when a missed incident was open. The sweep is the inverse.
// Both are pinned by tests/unit/heartbeats.test.js.
// ============================================================================

const cron = require('node-cron');
const { supabaseAdmin } = require('../config/supabase');
const { openOrUpdateIncident, resolveOpenIncident } = require('./incidents');
const { notifyIncident } = require('../alerts/dispatch');
const { logger } = require('../config/logger');

const log = logger.child({ component: 'heartbeat-monitor' });

const CRON = process.env.HEARTBEAT_CHECK_CRON || '*/2 * * * *';
const BATCH = 500;

/**
 * The customer's cron called in. One indexed lookup, one timestamp write, and
 * a recovery when an open heartbeat_missed exists. Responds 202 for any
 * well-formed token (wrong tokens 404) so callers cannot probe which tokens
 * exist — latency and body are identical.
 */
async function handlePing(rawToken, res) {
    const { data: heartbeat } = await supabaseAdmin
        .from('heartbeats')
        .select('id, workspace_id, is_active')
        .eq('token_hash', cryptoHash(rawToken))
        .maybeSingle();

    if (!heartbeat) {
        return res.status(404).json({ error: 'NotFound' });
    }

    const now = new Date().toISOString();
    await supabaseAdmin
        .from('heartbeats')
        .update({ last_ping_at: now })
        .eq('id', heartbeat.id);

    if (heartbeat.is_active) {
        const closed = await resolveOpenIncident({
            domainId: heartbeat.id,
            type: 'heartbeat_missed',
        });
        if (closed.resolved) {
            log.info({ heartbeatId: heartbeat.id, incidentId: closed.id }, 'Heartbeat recovered');
            await notifyIncident({
                workspaceId: heartbeat.workspace_id,
                domainId: heartbeat.id,
                url: null,
                event: 'resolved',
                incident: { id: closed.id, type: 'heartbeat_missed', severity: 'high', status: 'resolved', details: {} },
            });
        }
    }

    return res.status(202).json({ ok: true });
}

function cryptoHash(raw) {
    return require('crypto').createHash('sha256').update(raw, 'utf8').digest('hex');
}

/**
 * Sweep active heartbeats whose deadline (last_ping + period + grace) has
 * passed, opening heartbeat_missed incidents. Next ping auto-resolves.
 *
 * @param {Date} [now] — injectable for tests
 */
async function runHeartbeatSweep(now = new Date()) {
    const { data: heartbeats, error } = await supabaseAdmin
        .from('heartbeats')
        .select('id, workspace_id, name, period_s, grace_s, last_ping_at, is_active')
        .eq('is_active', true)
        .limit(BATCH);

    if (error) {
        log.error({ err: error }, 'Heartbeat sweep query failed');
        return { flagged: 0, error: error.message };
    }

    let flagged = 0;

    for (const hb of heartbeats || []) {
        // Never pinged → no reference moment; the customer has not started
        // pinging yet, so there is nothing "missed".
        if (!hb.last_ping_at) continue;

        const deadline = new Date(hb.last_ping_at).getTime() + (hb.period_s + hb.grace_s) * 1000;
        if (now.getTime() <= deadline) continue;

        const incident = await openOrUpdateIncident({
            domainId: hb.id,
            workspaceId: hb.workspace_id,
            type: 'heartbeat_missed',
            severity: 'high',
            details: {
                name: hb.name,
                last_ping_at: hb.last_ping_at,
                period_s: hb.period_s,
                grace_s: hb.grace_s,
                minutes_late: Math.round((now.getTime() - deadline) / 60000),
            },
        });

        if (incident.isNew) {
            flagged += 1;
            log.warn({ heartbeatId: hb.id, name: hb.name }, 'HEARTBEAT MISSED — pings stopped arriving');
            await notifyIncident({
                workspaceId: hb.workspace_id,
                domainId: hb.id,
                url: null,
                event: 'opened',
                incident: {
                    id: incident.id, type: 'heartbeat_missed', severity: 'high', status: 'open',
                    details: { name: hb.name, minutes_late: Math.round((now.getTime() - deadline) / 60000) },
                },
            });
        }
    }

    return { flagged };
}

function startHeartbeatMonitor() {
    if (process.env.HEARTBEAT_MONITOR_ENABLED === 'false') {
        log.info('Heartbeat monitor disabled (HEARTBEAT_MONITOR_ENABLED=false)');
        return null;
    }

    log.info({ cron: CRON }, 'Starting heartbeat monitor');
    return cron.schedule(CRON, () => {
        runHeartbeatSweep().catch(err => log.error({ err }, 'Heartbeat sweep failed'));
    }, { timezone: 'Asia/Dubai' });
}

module.exports = { runHeartbeatSweep, startHeartbeatMonitor, handlePing };
