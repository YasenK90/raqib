'use strict';

// ============================================================================
// Integrity Score — determinism, neutrality, clamping
// ----------------------------------------------------------------------------
// The score is a product artifact: consumers recompute and compare, so it
// must be deterministic from its inputs (pinned with fixed `now`), neutral
// about unobserved signals (a domain is never punished for what we haven't
// seen), and clamped (one bad input cannot distort past its component).
// ============================================================================

const { integrityScore, VERSION } = require('../../src/lib/integrityScore');

const NOW = new Date('2026-10-28T12:00:00Z');
const IN_60D = new Date('2026-12-27T12:00:00Z').toISOString();
const IN_5D = new Date('2026-11-02T12:00:00Z').toISOString();
const IN_200D = new Date('2027-05-15T12:00:00Z').toISOString();
const IN_10D = new Date('2026-11-07T12:00:00Z').toISOString();

const HEALTHY = {
    sslExpiresAt: IN_60D,
    domainExpiresAt: IN_200D,
    dnsBaseline: { nameservers: ['ns1.example'] },
    whoisBaseline: { registrar: 'Registrar, Inc.' },
    dnsChanged: false,
    whoisChanged: false,
    openIncidents: [],
    lastCheckedAt: new Date(NOW.getTime() - 5 * 60000).toISOString(),
    isDefaced: false,
    now: NOW,
};

describe('integrityScore', () => {
    it('gives a fully healthy, fully-observed domain a near-perfect score', () => {
        const { score, version, components } = integrityScore(HEALTHY);

        expect(score).toBeGreaterThanOrEqual(95);
        expect(score).toBeLessThanOrEqual(100);
        expect(version).toBe(VERSION);
        // Components sum to the score (each rounded only for display).
        const sum = Object.values(components).reduce((a, b) => a + b, 0);
        expect(Math.abs(sum - score)).toBeLessThanOrEqual(2);
    });

    it('is deterministic — same inputs, same score', () => {
        expect(integrityScore(HEALTHY).score).toBe(integrityScore(HEALTHY).score);
    });

    it('penalizes expiring SSL proportionally, not as a cliff', () => {
        const healthy = integrityScore(HEALTHY).score;
        const soon = integrityScore({ ...HEALTHY, sslExpiresAt: IN_10D }).score;
        const critical = integrityScore({ ...HEALTHY, sslExpiresAt: IN_5D }).score;

        expect(soon).toBeLessThan(healthy);
        expect(critical).toBeLessThan(soon);
        // A 5-day cert has ~8% of the 60-day headroom → loses most of the 25 pts.
        expect(healthy - critical).toBeGreaterThan(15);
    });

    it('zeroes the DNS half while a dns_change incident is open', () => {
        const base = integrityScore(HEALTHY).score;
        const changed = integrityScore({ ...HEALTHY, dnsChanged: true }).score;

        expect(base - changed).toBeCloseTo(10, 0); // DNS_WEIGHT / 2
    });

    it('treats unobserved baselines as neutral (half credit), not punishing', () => {
        const unobserved = integrityScore({
            ...HEALTHY,
            dnsBaseline: null,
            whoisBaseline: null,
        }).score;
        const observed = integrityScore(HEALTHY).score;

        // Each half (10 pts) gives half credit when unobserved → 5 + 5 = 10.
        expect(observed - unobserved).toBeCloseTo(10, 0);
    });

    it('scores a currently-defaced domain at the bottom', () => {
        const defaced = integrityScore({
            ...HEALTHY,
            isDefaced: true,
            openIncidents: [{ type: 'defacement', severity: 'critical', status: 'open' }],
        }).score;

        // The defacement cap dominates: an actively compromised site cannot
        // score above 40, whatever its certificate says.
        expect(defaced).toBeLessThanOrEqual(40);
    });

    it('clamps: no input combination can exceed 100 or go below 0', () => {
        // Absurdly far-out dates would exceed their weights without clamping.
        const absurd = integrityScore({
            ...HEALTHY,
            sslExpiresAt: '2099-01-01T00:00:00Z',
            domainExpiresAt: '2099-01-01T00:00:00Z',
        }).score;
        expect(absurd).toBeLessThanOrEqual(100);

        const worst = integrityScore({
            sslExpiresAt: '2020-01-01T00:00:00Z',
            domainExpiresAt: '2020-01-01T00:00:00Z',
            dnsChanged: true,
            whoisChanged: true,
            openIncidents: [
                { severity: 'critical', status: 'open' },
                { severity: 'critical', status: 'open' },
            ],
            lastCheckedAt: '2020-01-01T00:00:00Z',
            isDefaced: true,
            now: NOW,
        }).score;
        expect(worst).toBeGreaterThanOrEqual(0);
        expect(worst).toBeLessThan(40);
    });
});
