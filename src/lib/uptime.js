'use strict';

// ============================================================================
// Uptime history — the one implementation
// ----------------------------------------------------------------------------
// Extracted from the domains route so the domain page, the status page, and
// the public API all answer uptime from the same math. Input is downtime
// incidents (created_at, resolved_at); output is 30 daily points. An incident
// still open runs to `now` — that is what makes an ongoing outage visible on
// today's bar rather than invisible until it resolves.
// ============================================================================

const MINUTES_PER_DAY = 1440;

/**
 * Compute 30 days of daily uptime from downtime incidents.
 *
 * @param {Array<{created_at: string, resolved_at: string|null}>} incidents downtime incidents, any order
 * @param {Date} [now] injectable for tests; open incidents run to this instant
 * @returns {Array<{date: string, uptime: number, downtime_minutes: number}>} 30 points, oldest first
 */
function computeUptimeDays(incidents, now = new Date()) {
    /** @type {Record<string, number>} */
    const downtimeByDay = {};

    for (const inc of incidents || []) {
        const start = new Date(inc.created_at);
        const end = inc.resolved_at ? new Date(inc.resolved_at) : now;
        if (Number.isNaN(start.getTime())) continue;

        // Walk each day the incident spans, crediting the overlap to that day.
        let cursor = new Date(start);
        while (cursor < end) {
            const dayKey = cursor.toISOString().slice(0, 10);
            const dayStart = new Date(dayKey + 'T00:00:00Z');
            const dayEnd = new Date(dayStart);
            dayEnd.setUTCDate(dayEnd.getUTCDate() + 1);

            const overlapStart = Math.max(start.getTime(), dayStart.getTime());
            const overlapEnd = Math.min(end.getTime(), dayEnd.getTime());
            const minutes = Math.max(0, (overlapEnd - overlapStart) / 60000);

            downtimeByDay[dayKey] = (downtimeByDay[dayKey] || 0) + minutes;

            cursor = dayEnd;
        }
    }

    const days = [];
    for (let i = 29; i >= 0; i--) {
        const d = new Date(now);
        d.setUTCDate(d.getUTCDate() - i);
        const key = d.toISOString().slice(0, 10);
        const downMinutes = Math.min(downtimeByDay[key] || 0, MINUTES_PER_DAY);
        const uptime = Number((((MINUTES_PER_DAY - downMinutes) / MINUTES_PER_DAY) * 100).toFixed(2));
        days.push({ date: key, uptime, downtime_minutes: Math.round(downMinutes) });
    }
    return days;
}

/**
 * Aggregate a 30-day series to a single headline number (what status pages and
 * reports show as "30-day uptime").
 */
/**
 * @param {Array<{date: string, uptime: number, downtime_minutes: number}>} days
 * @returns {number}
 */
function uptimeAverage(days) {
    if (!days || days.length === 0) return 100;
    const sum = days.reduce((acc, d) => acc + d.uptime, 0);
    return Number((sum / days.length).toFixed(2));
}

module.exports = { computeUptimeDays, uptimeAverage };
