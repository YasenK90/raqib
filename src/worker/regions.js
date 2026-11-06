'use strict';

// ============================================================================
// Region confirmation — multi-region routing + the anti-false-positive policy
// ----------------------------------------------------------------------------
// With one region (the default), observations confirm immediately and nothing
// changes. With N regions configured (CHECK_REGIONS=primary,fra), a failure
// observed by ONE region is recorded as `suspected`; it confirms only when
// the same (domain, type) has been observed by at least `REGIONS_CONFIRM_MIN`
// distinct regions inside the confirmation window. A local network fault
// cannot page anyone.
//
// Two stores:
//   L1 in-memory Map — same-process observations, the fallback when the DB is
//                      unreachable. Losing it costs one observation cycle.
//   L2 probe_observations (migration 27) — the durable store. Two worker
//                      hosts each run their own process with their own L1,
//                      so cross-HOST corroboration only exists through the
//                      shared database. This is what makes "add a second
//                      region" a deployment task instead of a code change.
//
// Routing: WORKER_REGION names which region THIS process probes from. Jobs
// are enqueued per region into region-suffixed queues; a worker consumes its
// own region's queue only — a job labeled `fra` must be EXECUTED from the
// fra host, otherwise the label lies about the vantage point.
// ============================================================================

const { logger } = require('../config/logger');

const log = logger.child({ component: 'regions' });

const REGIONS = (process.env.CHECK_REGIONS || 'primary')
    .split(',')
    .map(r => r.trim().toLowerCase())
    .filter(Boolean);

const CONFIRM_MIN = parseInt(process.env.REGIONS_CONFIRM_MIN, 10) || Math.min(REGIONS.length, 2);
const WINDOW_MS = parseInt(process.env.REGIONS_CONFIRM_WINDOW_MS, 10) || 10 * 60 * 1000;

// Which region this worker probes from. Defaults to the first configured
// region — a single-region stack never needs to set it.
const WORKER_REGION = (process.env.WORKER_REGION || REGIONS[0] || 'primary').toLowerCase();

const LEGACY_QUEUE_NAME = 'domain-checks';

/**
 * The BullMQ queue a region's jobs live in. Single-region deployments keep
 * the legacy unsuffixed name so existing deployments, health checks and the
 * API-side queue handle stay byte-identical; multi-region stacks get one
 * queue per region.
 *
 * @param {string} [region]
 * @returns {string}
 */
function queueNameFor(region = WORKER_REGION) {
    if (!isMultiRegion()) return LEGACY_QUEUE_NAME;
    return `${LEGACY_QUEUE_NAME}:${region}`;
}

// key: `${domainId}:${type}` → [{ region, at }]
const observations = new Map();

function pruneMemory(key, now) {
    const list = (observations.get(key) || []).filter(o => now - o.at < WINDOW_MS);
    observations.set(key, list);
    return list;
}

/**
 * Record one region's observation: memory first (fallback path), then the
 * durable store. Returns the distinct-region count visible to THIS process —
 * for cross-host corroboration always go through processConfirmation, which
 * re-reads the window from the database.
 *
 * @param {string} domainId
 * @param {string} type
 * @param {string} region
 * @param {number} [now]
 */
async function recordObservation(domainId, type, region, now = Date.now()) {
    const key = `${domainId}:${type}`;
    const list = pruneMemory(key, now);
    list.push({ region, at: now });
    observations.set(key, list);

    try {
        const { supabaseAdmin } = require('../config/supabase');
        const { error } = await supabaseAdmin
            .from('probe_observations')
            .insert({ domain_id: domainId, type, region, observed_at: new Date(now).toISOString() });
        if (error) throw error;
    } catch (err) {
        // The in-memory store still answers for this process; only
        // cross-region corroboration degrades until the DB is back.
        log.warn({ err, domainId, type, region }, 'Observation persist failed — memory only');
    }

    const distinctRegions = new Set(list.map(o => o.region)).size;
    return { confirmed: distinctRegions >= CONFIRM_MIN, regions: list.map(o => o.region), distinctRegions, confirmMin: CONFIRM_MIN };
}

function isMultiRegion() {
    return REGIONS.length > 1;
}

/** Read the confirmation window from the durable store; null when unavailable. */
async function readDurableWindow(domainId, type, now) {
    try {
        const { supabaseAdmin } = require('../config/supabase');
        const since = new Date(now - WINDOW_MS).toISOString();
        const { data, error } = await supabaseAdmin
            .from('probe_observations')
            .select('region, observed_at')
            .eq('domain_id', domainId)
            .eq('type', type)
            .gte('observed_at', since)
            .order('observed_at', { ascending: false })
            .limit(200);
        if (error) throw error;
        return (data || []).map(r => ({ region: r.region, at: new Date(r.observed_at).getTime() }));
    } catch (err) {
        log.warn({ err, domainId, type }, 'Durable observation read failed — memory fallback');
        return null;
    }
}

/**
 * Process the confirmation policy for one observation. Single-region
 * deployments: always confirmed (identical to pre-region behavior, zero DB
 * traffic). Multi-region: records the observation (memory + durable), then
 * confirms against the distinct-region count across BOTH stores.
 *
 * @param {string} domainId
 * @param {string} type
 * @param {string} region
 * @param {number} [now]
 * @returns {Promise<{ confirmed: boolean, suspected: boolean, regions: string[], confirmMin: number }>}
 */
async function processConfirmation(domainId, type, region, now = Date.now()) {
    if (!isMultiRegion()) {
        return { confirmed: true, suspected: false, regions: [region], confirmMin: 1 };
    }

    const recorded = await recordObservation(domainId, type, region, now);

    // Cross-host corroboration: the durable window is authoritative. Merge
    // with memory so this process's freshest observations still count when a
    // row lands a moment late.
    const durable = await readDurableWindow(domainId, type, now);
    const merged = durable
        ? durable.concat(pruneMemory(`${domainId}:${type}`, now))
        : recorded.regions.map(r => ({ region: r, at: now }));

    const distinctRegions = new Set(merged.map(o => o.region)).size;
    return {
        confirmed: distinctRegions >= CONFIRM_MIN,
        suspected: distinctRegions < CONFIRM_MIN,
        regions: [...new Set(merged.map(o => o.region))],
        confirmMin: CONFIRM_MIN,
    };
}

module.exports = {
    processConfirmation, recordObservation, isMultiRegion,
    REGIONS, CONFIRM_MIN, WORKER_REGION, queueNameFor, LEGACY_QUEUE_NAME,
    _observations: observations,
};
