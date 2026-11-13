'use strict';

// ============================================================================
// Region confirmation + routing
// ----------------------------------------------------------------------------
// One region (default): everything confirms immediately, no DB traffic,
// identical to the pre-region behavior. Multi-region: an observation is
// `suspected` until REGIONS_CONFIRM_MIN DISTINCT regions observe the same
// (domain, type) inside the window — across processes and hosts, which only
// works because observations persist to probe_observations (migration 27).
// The supabase mock is seeded per test to simulate what OTHER regions'
// workers wrote.
// ============================================================================

const dbRows = { current: [] };
const insertedRows = { current: [] };
const dbFailure = { current: false };

jest.mock('../../src/config/supabase', () => ({
    supabaseAdmin: {
        from: jest.fn((_table) => {
            // Honest-enough select: eq filters narrow the seeded rows so a
            // (domain, type) read cannot see another pair's observations.
            const state = { filters: {} };
            const chain = {
                insert: jest.fn((rows) => {
                    if (dbFailure.current) {
                        return Promise.resolve({ data: null, error: { message: 'insert failed' } });
                    }
                    insertedRows.current.push(...(Array.isArray(rows) ? rows : [rows]));
                    return Promise.resolve({ data: null, error: null });
                }),
                select: jest.fn(() => chain),
                eq: jest.fn((col, val) => { state.filters[col] = val; return chain; }),
                gte: jest.fn(() => chain),
                order: jest.fn(() => chain),
                limit: jest.fn(() => {
                    if (dbFailure.current) {
                        return Promise.resolve({ data: null, error: { message: 'read failed' } });
                    }
                    const rows = dbRows.current.filter(r => (
                        (state.filters.domain_id === undefined || r.domain_id === state.filters.domain_id) &&
                        (state.filters.type === undefined || r.type === state.filters.type)
                    ));
                    return Promise.resolve({ data: rows, error: null });
                }),
            };
            return chain;
        }),
    },
}));

jest.mock('../../src/config/logger', () => ({
    logger: { child: () => ({ warn: jest.fn(), error: jest.fn(), info: jest.fn() }) },
}));

function loadRegions() {
    let mod;
    jest.isolateModules(() => {
        mod = require('../../src/worker/regions');
    });
    return mod;
}

describe('single region (default)', () => {
    afterEach(() => {
        delete process.env.CHECK_REGIONS;
    });

    it('confirms immediately with zero DB traffic — pre-region behavior byte-identical', async () => {
        const regions = loadRegions();
        const result = await regions.processConfirmation('dom_1', 'downtime', 'primary', Date.now());
        expect(result).toEqual({ confirmed: true, suspected: false, regions: ['primary'], confirmMin: 1 });
        expect(insertedRows.current).toHaveLength(0);
        expect(regions.isMultiRegion()).toBe(false);
    });

    it('routes everything through the legacy queue name', () => {
        const regions = loadRegions();
        expect(regions.queueNameFor()).toBe('domain-checks');
        expect(regions.queueNameFor('primary')).toBe('domain-checks');
        expect(regions.WORKER_REGION).toBe('primary');
    });
});

describe('multi-region (CHECK_REGIONS=primary,fra)', () => {
    beforeEach(() => {
        jest.resetModules();
        process.env.CHECK_REGIONS = 'primary,fra';
        process.env.REGIONS_CONFIRM_MIN = '2';
        dbRows.current = [];
        insertedRows.current = [];
        dbFailure.current = false;
    });
    afterEach(() => {
        delete process.env.CHECK_REGIONS;
        delete process.env.REGIONS_CONFIRM_MIN;
    });

    it('one region observing = suspected; the second distinct region confirms', async () => {
        const regions = loadRegions();

        const first = await regions.processConfirmation('dom_1', 'downtime', 'primary', Date.now());
        expect(first).toMatchObject({ confirmed: false, suspected: true });
        expect(first.regions).toEqual(['primary']);

        // The second region's observation reads the durable window and sees
        // the first region's persisted row — two distinct regions, confirmed.
        dbRows.current = insertedRows.current.map(r => ({ region: r.region, observed_at: r.observed_at }));
        const second = await regions.processConfirmation('dom_1', 'downtime', 'fra', Date.now());
        expect(second).toMatchObject({ confirmed: true, suspected: false });
        expect(second.regions.sort()).toEqual(['fra', 'primary']);
    });

    it('repeats from the SAME region never corroborate', async () => {
        const regions = loadRegions();

        const first = await regions.processConfirmation('dom_1', 'downtime', 'primary', Date.now());
        dbRows.current = insertedRows.current.map(r => ({ region: r.region, observed_at: r.observed_at }));
        const second = await regions.processConfirmation('dom_1', 'downtime', 'primary', Date.now() + 1000);

        expect(first.confirmed).toBe(false);
        expect(second.confirmed).toBe(false);
        expect(second.regions).toEqual(['primary']);
    });

    it('corroboration is per (domain, type): another domain never confirms this one', async () => {
        const regions = loadRegions();

        await regions.processConfirmation('dom_1', 'downtime', 'primary', Date.now());
        dbRows.current = insertedRows.current
            .filter(r => r.domain_id !== 'dom_2')
            .map(r => ({ region: r.region, observed_at: r.observed_at }));

        const result = await regions.processConfirmation('dom_2', 'downtime', 'fra', Date.now());
        expect(result.confirmed).toBe(false);
    });

    it('cross-HOST corroboration works without any shared memory: seed only DB rows', async () => {
        // Simulates the second host: ITS process has an empty in-memory store;
        // the first region's observation exists only as a DB row.
        const regions = loadRegions();
        const now = Date.now();
        dbRows.current = [
            { domain_id: 'dom_1', type: 'defacement', region: 'primary', observed_at: new Date(now - 60_000).toISOString() },
        ];

        const result = await regions.processConfirmation('dom_1', 'defacement', 'fra', now);
        expect(result).toMatchObject({ confirmed: true });
        expect(result.regions.sort()).toEqual(['fra', 'primary']);
    });

    it('DB failure falls back to memory-only: suspected, not a crash', async () => {
        const regions = loadRegions();
        dbFailure.current = true;

        const result = await regions.processConfirmation('dom_1', 'downtime', 'primary', Date.now());
        expect(result).toMatchObject({ confirmed: false, suspected: true, regions: ['primary'] });
    });

    it('routes each region to its own suffixed queue; workers keep the legacy name only single-region', () => {
        const regions = loadRegions();
        expect(regions.queueNameFor('primary')).toBe('domain-checks:primary');
        expect(regions.queueNameFor('fra')).toBe('domain-checks:fra');
        expect(regions.WORKER_REGION).toBe('primary'); // first configured region when unset
    });
});
