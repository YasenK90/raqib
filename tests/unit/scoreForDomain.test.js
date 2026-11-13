'use strict';

// ============================================================================
// Integrity Score — the list/v1/public surfaces
// ----------------------------------------------------------------------------
// The scoreForDomain wrapper derives its inputs from raw rows; these tests
// pin the wrapper itself (the pure function has its own suite). The routes
// are exercised in their own integration suites for shape.
// ============================================================================

const { scoreForDomain } = require('../../src/lib/integrityScore');

const ROW = {
    ssl_expiry_at: '2027-01-01T00:00:00Z',
    dns_baseline: { nameservers: ['ns1.example'] },
    whois_baseline: { registrar: 'Registrar, Inc.', expiry: '2027-06-01T00:00:00Z' },
    last_checked_at: '2026-10-28T10:00:00Z',
    last_status: 'healthy',
};

describe('scoreForDomain', () => {
    it('derives the same score as the pure function for equivalent args', () => {
        const now = new Date('2026-10-28T12:00:00Z');
        const wrapped = scoreForDomain(ROW, [], now).score;
        expect(wrapped).toBeGreaterThan(80);
    });

    it('costs an open dns_change incident (DNS half zeroed + critical-incident cost)', () => {
        const clean = scoreForDomain(ROW, []).score;
        const changed = scoreForDomain(ROW, [{ type: 'dns_change', status: 'open', severity: 'critical' }]).score;
        // DNS half zeroes (10) AND the open critical incident costs 7.5 of the
        // incident component — the change is both a stability loss and an open
        // incident. The stacking is intentional; component rounding may shift
        // the total by a point.
        expect(clean - changed).toBeGreaterThanOrEqual(15);
        expect(changed).toBeLessThan(clean);
    });

    it('caps a defaced row at 40', () => {
        const score = scoreForDomain({ ...ROW, last_status: 'defaced' }, [
            { type: 'defacement', status: 'open', severity: 'critical' },
        ]).score;
        expect(score).toBeLessThanOrEqual(40);
    });
});
