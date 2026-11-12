'use strict';

// ============================================================================
// Screenshot retention
// ----------------------------------------------------------------------------
// Screenshots have persisted since PR #2, and storage now grows unbounded: an
// incident's capture is evidence while the incident is live, but a year of
// resolved incidents is a bucket of dead PNGs. This sweep ages out *incident*
// screenshots past the retention window and nulls the stored path, so the
// evidence UI keeps saying "screenshot no longer retained" instead of 400ing
// on a signed URL for an object that is gone.
//
// Baselines are never touched: they live in their own bucket, they are the
// detector's reference state, and sweeping one would blind the check pipeline.
// Open incidents keep their screenshots — that evidence is exactly why they
// are still open.
// ============================================================================

const cron = require('node-cron');
const { supabaseAdmin } = require('../config/supabase');
const { BUCKETS } = require('../storage/screenshots');
const { logger } = require('../config/logger');

const log = logger.child({ component: 'retention' });

const RETENTION_DAYS = parseInt(process.env.SCREENSHOT_RETENTION_DAYS, 10) || 90;
const ROW_RETENTION_DAYS = parseInt(process.env.INCIDENT_ROW_RETENTION_DAYS, 10) || 365;
const AUDIT_RETENTION_DAYS = parseInt(process.env.AUDIT_RETENTION_DAYS, 10) || 365;
const BATCH = 200;

/**
 * Delete stored screenshots for resolved incidents older than the retention
 * window, in batches until the backlog is clear.
 *
 * @param {Date} [now] — injectable for tests
 * @returns {Promise<{deleted: number, disabled?: boolean}>}
 */
async function runRetentionSweep(now = new Date()) {
    if (process.env.SCREENSHOT_RETENTION_DAYS === '0') {
        return { deleted: 0, disabled: true };
    }

    const cutoff = new Date(now.getTime() - RETENTION_DAYS * 24 * 60 * 60 * 1000).toISOString();
    let deleted = 0;

    for (;;) {
        const { data: expired, error } = await supabaseAdmin
            .from('incident_logs')
            .select('id, screenshot_path')
            .eq('status', 'resolved')
            .not('screenshot_path', 'is', null)
            .lt('resolved_at', cutoff)
            .limit(BATCH);

        if (error) {
            log.error({ err: error }, 'Retention query failed');
            return { deleted, error: error.message };
        }

        if (!expired || expired.length === 0) break;

        const paths = expired.map(i => i.screenshot_path);
        const { error: removeErr } = await supabaseAdmin
            .storage
            .from(BUCKETS.INCIDENTS)
            .remove(paths);

        if (removeErr) {
            // Bucket state is the source of truth for deletion — if storage
            // says no, leave the paths so the next sweep retries them.
            log.error({ err: removeErr, count: paths.length }, 'Screenshot deletion failed');
            return { deleted, error: removeErr.message };
        }

        // Null the paths whether or not every object existed — a path whose
        // object is already gone must not pin the row in this sweep forever.
        const { error: nullErr } = await supabaseAdmin
            .from('incident_logs')
            .update({ screenshot_path: null })
            .in('id', expired.map(i => i.id));

        if (nullErr) {
            log.error({ err: nullErr }, 'Could not clear screenshot paths');
            return { deleted };
        }

        deleted += paths.length;
        log.info({ count: paths.length }, 'Incident screenshots aged out');

        if (expired.length < BATCH) break;
    }

    await pruneResolvedIncidentRows(now);
    await pruneAuditLogs(now);
    await pruneProbeObservations(now);
    await pruneCheckResults(now);

    return { deleted };
}

/**
 * Delete resolved incidents older than the row-retention floor (365 days).
 * All uptime/status consumers read 30–90 day windows, so the floor is safe.
 * Baselines live on the domains table and are never touched here.
 */
// Probe observations only need crash-recovery depth (the confirmation window
// is minutes); 30 days is generous. Bounded batches like the other prunes.
// The check-outcome series is the performance-stats foundation; 90 days is
// the longest chart window any surface reads. env '0' disables.
async function pruneCheckResults(now) {
    if (process.env.CHECK_RESULT_RETENTION_DAYS === '0') return;
    const days = parseInt(process.env.CHECK_RESULT_RETENTION_DAYS, 10) || 90;
    const cutoff = new Date(now.getTime() - days * 24 * 60 * 60 * 1000).toISOString();
    let deleted = 0;

    for (;;) {
        const { data: rows, error } = await supabaseAdmin
            .from('check_results')
            .select('id')
            .lt('checked_at', cutoff)
            .limit(BATCH);

        if (error) {
            log.error({ err: error }, 'Check-result retention query failed');
            return;
        }
        if (!rows || rows.length === 0) break;

        const { error: delErr } = await supabaseAdmin
            .from('check_results')
            .delete()
            .in('id', rows.map(r => r.id));
        if (delErr) {
            log.error({ err: delErr }, 'Check-result deletion failed');
            return;
        }

        deleted += rows.length;
        if (rows.length < BATCH) break;
    }
    if (deleted > 0) log.info({ deleted }, 'Check results swept (older than floor)');
    return deleted;
}

async function pruneProbeObservations(now) {
    const cutoff = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000).toISOString();
    let deleted = 0;

    for (;;) {
        const { data: rows, error } = await supabaseAdmin
            .from('probe_observations')
            .select('id')
            .lt('observed_at', cutoff)
            .limit(BATCH);

        if (error) {
            log.error({ err: error }, 'Probe observation retention query failed');
            return;
        }
        if (!rows || rows.length === 0) break;

        const { error: delErr } = await supabaseAdmin
            .from('probe_observations')
            .delete()
            .in('id', rows.map(r => r.id));
        if (delErr) {
            log.error({ err: delErr }, 'Probe observation deletion failed');
            return;
        }

        deleted += rows.length;
        if (rows.length < BATCH) break;
    }
    if (deleted > 0) log.info({ deleted }, 'Probe observations swept (older than 30d)');
    return deleted;
}

async function pruneResolvedIncidentRows(now) {
    const cutoff = new Date(now.getTime() - ROW_RETENTION_DAYS * 24 * 60 * 60 * 1000).toISOString();
    let deleted = 0;

    for (;;) {
        const { data: rows, error } = await supabaseAdmin
            .from('incident_logs')
            .select('id')
            .eq('status', 'resolved')
            .lt('resolved_at', cutoff)
            .limit(BATCH);

        if (error) {
            log.error({ err: error }, 'Incident row retention query failed');
            return;
        }
        if (!rows || rows.length === 0) break;

        const { error: delErr } = await supabaseAdmin
            .from('incident_logs')
            .delete()
            .in('id', rows.map(r => r.id));
        if (delErr) {
            log.error({ err: delErr }, 'Incident row deletion failed');
            return;
        }

        deleted += rows.length;
        log.info({ count: rows.length }, 'Resolved incident rows archived out (older than floor)');
        if (rows.length < BATCH) break;
    }
    return deleted;
}

/** audit_logs rows past the floor — the trigger keeps writing regardless. */
async function pruneAuditLogs(now) {
    const cutoff = new Date(now.getTime() - AUDIT_RETENTION_DAYS * 24 * 60 * 60 * 1000).toISOString();
    const { count, error } = await supabaseAdmin
        .from('audit_logs')
        .delete()
        .lt('created_at', cutoff)
        .limit(BATCH * 4);

    if (error) {
        log.error({ err: error }, 'Audit log retention failed');
        return;
    }
    if (count) log.info({ count }, 'Audit log rows pruned');
}

/** Start the daily cron. Staggered after the 03:00 Dubai billing renewal. */
function startRetentionCron() {
    const cronExpr = process.env.SCREENSHOT_RETENTION_CRON || '0 4 * * *';

    log.info({ cron: cronExpr, retentionDays: RETENTION_DAYS }, 'Starting screenshot retention');
    return cron.schedule(cronExpr, () => {
        runRetentionSweep().catch(err => log.error({ err }, 'Retention sweep failed'));
    }, { timezone: 'Asia/Dubai' });
}

module.exports = { runRetentionSweep, startRetentionCron, pruneResolvedIncidentRows, pruneAuditLogs };
