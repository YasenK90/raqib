'use strict';

// ============================================================================
// Check-series statistics
// ----------------------------------------------------------------------------
// The honest-data property is what makes this module worth its table: a day
// with no checks is NULL, not 100. Pinned: median/p95 math, UTC day bucketing,
// missing-coverage nulls, latency only from healthy outcomes, and the
// average-uptime / headline-median helpers.
// ============================================================================

const { latencyByDay, uptimeFromChecks, averageUptime, medianResponseMs } = require('../../src/lib/checkStats');

const NOW = new Date('2026-11-12T15:00:00Z');
const DAY = (offset, hour = 12) => `2026-11-${String(12 - offset).padStart(2, '0')}T${String(hour).padStart(2, '0')}:00:00Z`;

describe('uptimeFromChecks', () => {
    it('computes per-day uptime from outcomes', () => {
        const rows = [
            { status: 'healthy', checked_at: DAY(0, 8) },
            { status: 'healthy', checked_at: DAY(0, 9) },
            { status: 'down', checked_at: DAY(0, 10) },
        ];
        const days = uptimeFromChecks(rows, 1, NOW);
        expect(days).toHaveLength(1);
        expect(days[0]).toEqual({ date: '2026-11-12', checks: 3, uptime: 66.67 });
    });

    it('a day with no rows is null — missing coverage is NOT 100%', () => {
        const days = uptimeFromChecks([{ status: 'healthy', checked_at: DAY(1) }], 2, NOW);
        expect(days[0].date).toBe('2026-11-11');
        expect(days[0].uptime).toBe(100);
        expect(days[1].date).toBe('2026-11-12');
        expect(days[1].uptime).toBeNull();
        expect(days[1].checks).toBe(0);
    });

    it('defaced counts as failing; visual_error counts as up (HTTP was fine)', () => {
        const rows = [
            { status: 'defaced', checked_at: DAY(0) },
            { status: 'visual_error', checked_at: DAY(0) },
        ];
        expect(uptimeFromChecks(rows, 1, NOW)[0].uptime).toBe(50);
    });

    it('rows outside the window do not leak into buckets', () => {
        const rows = [{ status: 'down', checked_at: '2026-09-01T12:00:00Z' }];
        const days = uptimeFromChecks(rows, 3, NOW);
        expect(days.every(d => d.checks === 0)).toBe(true);
    });

    it('averageUptime averages only covered days; no data at all → null', () => {
        expect(averageUptime([{ uptime: 100 }, { uptime: null }, { uptime: 90 }])).toBe(95);
        expect(averageUptime([{ uptime: null }, { uptime: null }])).toBeNull();
    });
});

describe('latencyByDay', () => {
    it('medians and p95 come from healthy outcomes only', () => {
        const rows = [
            { status: 'healthy', response_ms: 100, checked_at: DAY(0) },
            { status: 'healthy', response_ms: 200, checked_at: DAY(0) },
            { status: 'healthy', response_ms: 300, checked_at: DAY(0) },
            { status: 'down', response_ms: 5000, checked_at: DAY(0) }, // timeout — ignored
        ];
        const [today] = latencyByDay(rows, 1, NOW);
        expect(today.median).toBe(200);
        expect(today.p95).toBe(290); // linear interpolation: rank 1.9
        expect(today.samples).toBe(3);
    });

    it('empty day → null median, not zero', () => {
        const [yesterday, today] = latencyByDay([{ status: 'healthy', response_ms: 100, checked_at: DAY(0) }], 2, NOW);
        expect(yesterday.median).toBeNull();
        expect(today.median).toBe(100);
    });

    it('p95 interpolates on small samples', () => {
        const rows = [{ status: 'healthy', response_ms: 100, checked_at: DAY(0) }];
        expect(latencyByDay(rows, 1, NOW)[0].p95).toBe(100);
        const two = [{ status: 'healthy', response_ms: 100, checked_at: DAY(0) },
                     { status: 'healthy', response_ms: 200, checked_at: DAY(0) }];
        expect(latencyByDay(two, 1, NOW)[0].p95).toBe(195);
    });
});

describe('medianResponseMs', () => {
    it('headline median ignores failures and nulls', () => {
        expect(medianResponseMs([
            { status: 'healthy', response_ms: 150 },
            { status: 'healthy', response_ms: 250 },
            { status: 'down', response_ms: 9000 },
            { status: 'healthy', response_ms: null },
        ])).toBe(200); // healthy values are [150, 250] → median 200
        expect(medianResponseMs([])).toBeNull();
    });
});
