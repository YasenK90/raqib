'use strict';

// ============================================================================
// Region confirmation — the multi-region anti-false-positive policy
// ----------------------------------------------------------------------------
// One region (default): everything confirms immediately, identical to the
// pre-region behavior. Two regions: a failure observed once is `suspected`
// (recorded with its region, not paged); it confirms when a second region
// agrees inside the window. The observation store is in-memory — losing it on
// restart costs one extra observation, never an incident.
// ============================================================================

const { processConfirmation } = require('../../src/worker/regions');

describe('processConfirmation — single region (default)', () => {
    it('confirms immediately, identical to pre-region behavior', () => {
        const result = processConfirmation('dom_1', 'downtime', 'primary', Date.now());
        expect(result).toEqual({ confirmed: true, suspected: false, regions: ['primary'] });
    });
});

describe('processConfirmation — two regions (CHECK_REGIONS=primary,fra)', () => {
    // Reset the in-memory observation store between tests.
    let regions;
    beforeEach(() => {
        jest.resetModules();
        process.env.CHECK_REGIONS = 'primary,fra';
        process.env.REGIONS_CONFIRM_MIN = '2';
        jest.isolateModules(() => {
            regions = require('../../src/worker/regions');
        });
    });
    afterEach(() => {
        delete process.env.CHECK_REGIONS;
        delete process.env.REGIONS_CONFIRM_MIN;
    });

    it('marks a first observation suspected — recorded, not paged', () => {
        const result = regions.processConfirmation('dom_1', 'downtime', 'primary', Date.now());
        expect(result.confirmed).toBe(false);
        expect(result.suspected).toBe(true);
        expect(result.regions).toEqual(['primary']);
    });

    it('confirms when a second region agrees inside the window', () => {
        const now = Date.now();
        regions.processConfirmation('dom_1', 'downtime', 'primary', now);
        const second = regions.processConfirmation('dom_1', 'downtime', 'fra', now + 30000);

        expect(second.confirmed).toBe(true);
        expect(second.regions).toEqual(['primary', 'fra']);
    });

    it('ignores repeat observations from the same region (distinct-regions rule)', () => {
        const now = Date.now();
        regions.processConfirmation('dom_1', 'downtime', 'primary', now);
        regions.processConfirmation('dom_1', 'downtime', 'primary', now + 10000);
        const stillSuspected = regions.processConfirmation('dom_1', 'downtime', 'primary', now + 20000);

        expect(stillSuspected.confirmed).toBe(false);
    });

    it('expires observations outside the confirmation window', () => {
        const now = Date.now();
        regions.processConfirmation('dom_1', 'downtime', 'primary', now);
        // 11 minutes later — past the 10-minute default window.
        const later = regions.processConfirmation('dom_1', 'downtime', 'fra', now + 11 * 60000);

        expect(later.confirmed).toBe(false);
    });

    it('keys observations per (domain, type) — different domains do not corroborate', () => {
        const now = Date.now();
        regions.processConfirmation('dom_1', 'downtime', 'primary', now);
        const other = regions.processConfirmation('dom_2', 'downtime', 'fra', now);

        expect(other.confirmed).toBe(false);
    });
});
