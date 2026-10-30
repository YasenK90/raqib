'use strict';

// ============================================================================
// Region confirmation — multi-region groundwork (3.1)
// ----------------------------------------------------------------------------
// With one region (the default), observations confirm immediately and nothing
// changes. With N regions configured, a failure observed by ONE region is
// recorded as `suspected`; it confirms only when the same (domain, type) has
// been observed by at least `REGIONS_CONFIRM_MIN` distinct regions inside the
// confirmation window. This is the standard anti-false-positive defense: a
// local network fault cannot page anyone.
//
// Observations are in-memory with a TTL — they describe "what did the fleet
// see in the last few minutes", a question Redis-adjacent caches answer well.
// Losing them on restart costs one extra observation cycle, never an incident.
// ============================================================================

const REGIONS = (process.env.CHECK_REGIONS || 'primary')
    .split(',')
    .map(r => r.trim().toLowerCase())
    .filter(Boolean);

const CONFIRM_MIN = parseInt(process.env.REGIONS_CONFIRM_MIN, 10) || Math.min(REGIONS.length, 2);
const WINDOW_MS = parseInt(process.env.REGIONS_CONFIRM_WINDOW_MS, 10) || 10 * 60 * 1000;

// key: `${domainId}:${type}` → [{ region, at }]
const observations = new Map();

function recordObservation(domainId, type, region, now = Date.now()) {
    const key = `${domainId}:${type}`;
    const list = (observations.get(key) || []).filter(o => now - o.at < WINDOW_MS);
    list.push({ region, at: now });
    observations.set(key, list);

    const distinctRegions = new Set(list.map(o => o.region)).size;
    return {
        confirmed: distinctRegions >= CONFIRM_MIN,
        regions: list.map(o => o.region),
        distinctRegions,
        confirmMin: CONFIRM_MIN,
    };
}

function isMultiRegion() {
    return REGIONS.length > 1;
}

/**
 * Process the confirmation policy for one observation. Single-region
 * deployments: always confirmed (identical to pre-region behavior).
 *
 * @returns {{ confirmed: boolean, suspected: boolean, regions: string[] }}
 */
function processConfirmation(domainId, type, region, now = Date.now()) {
    if (!isMultiRegion()) {
        return { confirmed: true, suspected: false, regions: [region] };
    }

    const result = recordObservation(domainId, type, region, now);
    return {
        confirmed: result.confirmed,
        suspected: !result.confirmed,
        regions: result.regions,
    };
}

module.exports = { processConfirmation, recordObservation, isMultiRegion, REGIONS, CONFIRM_MIN, _observations: observations };
