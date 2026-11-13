'use strict';

// ============================================================================
// Check-series statistics — uptime and latency from per-check outcomes
// ----------------------------------------------------------------------------
// The check_results table (migration 33) is the honest source for uptime and
// response-time stats. Unlike the incident-derived series (src/lib/uptime.js),
// missing coverage counts as MISSING, not as 100%: a day where the worker
// never ran renders null, and the UI says "no data" instead of lying.
//
// Both functions take rows already fetched for the window
// ({ status, response_ms, checked_at }) and the window length in days.
// ============================================================================

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Percentile of a numeric array (linear-interpolated, small n so sorting is
 * free). Empty array → null.
 *
 * @param {number[]} values
 * @param {number} p — 0..100
 * @returns {number|null}
 */
function percentile(values, p) {
    if (!values || values.length === 0) return null;
    const sorted = [...values].sort((a, b) => a - b);
    if (sorted.length === 1) return sorted[0];
    const rank = ((sorted.length - 1) * p) / 100;
    const lo = Math.floor(rank);
    const hi = Math.ceil(rank);
    if (lo === hi) return sorted[lo];
    return sorted[lo] + (sorted[hi] - sorted[lo]) * (rank - lo);
}

/**
 * Daily response-time stats. Only HEALTHY outcomes carry meaningful probe
 * latency — a failed check's duration measures the timeout, not the site.
 *
 * @param {Array<{status: string, response_ms: number|null, checked_at: string}>} rows
 * @param {number} days — window length
 * @param {Date} [now]
 * @returns {Array<{date: string, median: number|null, p95: number|null, samples: number}>}
 *   oldest → newest, `days` entries; days with no healthy checks carry nulls.
 */
function latencyByDay(rows, days, now = new Date()) {
    const today = Date.UTC(
        now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()
    );
    const buckets = [];
    for (let i = days - 1; i >= 0; i -= 1) {
        const start = today - i * DAY_MS;
        buckets.push({
            date: new Date(start).toISOString().slice(0, 10),
            healthy: [],
        });
    }
    const byDate = new Map(buckets.map(b => [b.date, b]));

    for (const row of rows || []) {
        if (row.status !== 'healthy' || row.response_ms == null) continue;
        const at = new Date(row.checked_at);
        const key = Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate());
        const bucket = byDate.get(new Date(key).toISOString().slice(0, 10));
        if (bucket) bucket.healthy.push(row.response_ms);
    }

    return buckets.map(({ date, healthy }) => ({
        date,
        median: healthy.length ? Math.round(percentile(healthy, 50)) : null,
        p95: healthy.length ? Math.round(percentile(healthy, 95)) : null,
        samples: healthy.length,
    }));
}

// Uptime denominator per day: a day counts a check as covering it if the
// check fell inside that UTC day. Checks happen per domain cadence — the
// honest question per day is "did checks run, and did they pass?"
const FAILING = new Set(['down', 'defaced']);

/**
 * Daily uptime from check outcomes. Days with zero rows (worker down,
 * domain created mid-window) → null, NOT 100.
 *
 * @param {Array<{status: string, checked_at: string}>} rows
 * @param {number} days — window length
 * @param {Date} [now]
 * @returns {Array<{date: string, uptime: number|null, checks: number}>}
 */
function uptimeFromChecks(rows, days, now = new Date()) {
    const today = Date.UTC(
        now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()
    );
    const buckets = [];
    for (let i = days - 1; i >= 0; i -= 1) {
        const start = today - i * DAY_MS;
        buckets.push({
            date: new Date(start).toISOString().slice(0, 10),
            ok: 0,
            total: 0,
        });
    }
    const byDate = new Map(buckets.map(b => [b.date, b]));

    for (const row of rows || []) {
        const at = new Date(row.checked_at);
        const key = Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate());
        const bucket = byDate.get(new Date(key).toISOString().slice(0, 10));
        if (!bucket) continue;
        bucket.total += 1;
        if (!FAILING.has(row.status)) bucket.ok += 1;
    }

    return buckets.map(({ date, ok, total }) => ({
        date,
        checks: total,
        uptime: total === 0 ? null : Number(((ok / total) * 100).toFixed(2)),
    }));
}

/**
 * Average uptime across days that HAVE coverage. null when the window has no
 * data at all (the surface decides what to render).
 *
 * @param {Array<{uptime: number|null}>} days — uptimeFromChecks output
 * @returns {number|null}
 */
function averageUptime(days) {
    const covered = (days || []).filter(d => d.uptime != null);
    if (covered.length === 0) return null;
    const sum = covered.reduce((acc, d) => acc + d.uptime, 0);
    return Number((sum / covered.length).toFixed(2));
}

/**
 * Median healthy response time over a window (the headline stat).
 *
 * @param {Array<{status: string, response_ms: number|null}>} rows
 * @returns {number|null} milliseconds
 */
function medianResponseMs(rows) {
    return percentile((rows || []).filter(r => r.status === 'healthy' && r.response_ms != null)
        .map(r => r.response_ms), 50);
}

module.exports = { latencyByDay, uptimeFromChecks, averageUptime, medianResponseMs, percentile };
