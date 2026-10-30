'use strict';

// ============================================================================
// DNS hijack monitor — phase A sweep
// ----------------------------------------------------------------------------
// The sweep's decisions are the feature: first observation re-baselines
// silently (never flag what there is no reference for), a changed NS set opens
// one critical dns_change incident with both sets as evidence and notifies
// once, an unchanged NS set recovers an open incident (the domain moved back),
// and a resolver blip is skipped rather than treated as evidence.
// ============================================================================

// NS records per hostname, read at call time so tests can re-point domains.
const mockNsHosts = {};
const mockUpdatePatches = [];
const mockDomainsSelect = { data: [], error: null };

jest.mock('dns', () => {
    const actual = jest.requireActual('dns');
    return {
        ...actual,
        getServers: () => ['8.8.8.8'],
        Resolver: class {
            setServers() {}
            resolveNs(hostname, cb) {
                const records = mockNsHosts[hostname];
                if (records === 'FAIL') {
                    process.nextTick(() => cb(new Error('SERVFAIL')));
                    return;
                }
                process.nextTick(() => cb(null, records || []));
            }
        },
    };
});

jest.mock('../../src/config/supabase', () => ({
    supabaseAdmin: {
        from: jest.fn(() => {
            const chain = {
                select: jest.fn(() => chain),
                eq: jest.fn(() => chain),
                in: jest.fn(() => chain),
                limit: jest.fn(() => Promise.resolve(mockDomainsSelect)),
                update: jest.fn((patch) => { mockUpdatePatches.push(patch); return chain; }),
                then: (resolve) => resolve({ data: null, error: null }),
            };
            return chain;
        }),
    },
}));

const mockOpenOrUpdate = jest.fn();
const mockResolveOpen = jest.fn();
const mockNotify = jest.fn();

jest.mock('../../src/worker/incidents', () => ({
    openOrUpdateIncident: (...a) => mockOpenOrUpdate(...a),
    resolveOpenIncident: (...a) => mockResolveOpen(...a),
    AUTO_RESOLVING_TYPES: new Set(['downtime', 'ssl_warning', 'ssl_expiry', 'dns_change']),
}));

jest.mock('../../src/alerts/dispatch', () => ({
    notifyIncident: (...a) => mockNotify(...a),
}));

const { runDnsSweep, observeNameservers } = require('../../src/worker/dns');

const DOMAIN = (overrides = {}) => ({
    id: 'dom_1',
    url: 'https://acme.example/',
    workspace_id: 'ws_1',
    dns_baseline: null,
    ...overrides,
});

beforeEach(() => {
    jest.clearAllMocks();
    mockUpdatePatches.length = 0;
    mockDomainsSelect.data = [];
    mockDomainsSelect.error = null;
    mockOpenOrUpdate.mockResolvedValue({ id: 'inc_1', isNew: true, occurrenceCount: 1 });
    mockResolveOpen.mockResolvedValue({ resolved: false, id: null });
    mockNotify.mockResolvedValue({ notified: true, reason: 'ok', channels: ['email'], failures: [] });
});

describe('observeNameservers', () => {
    it('returns a sorted NS set', async () => {
        mockNsHosts['acme.example'] = ['b.ns.example', 'a.ns.example'];
        expect(await observeNameservers('acme.example')).toEqual(['a.ns.example', 'b.ns.example']);
    });
});

describe('runDnsSweep', () => {
    it('stores a baseline on first observation without flagging anything', async () => {
        mockNsHosts['acme.example'] = ['ns1.example', 'ns2.example'];
        mockDomainsSelect.data = [DOMAIN()];

        const stats = await runDnsSweep(new Date('2026-10-27T12:00:00Z'));

        expect(stats.observed).toBe(1);
        expect(stats.rebaselined).toBe(1);
        expect(stats.flagged).toBe(0);
        expect(mockUpdatePatches[0]).toEqual({
            dns_baseline: {
                nameservers: ['ns1.example', 'ns2.example'],
                observedAt: '2026-10-27T12:00:00.000Z',
            },
        });
        expect(mockOpenOrUpdate).not.toHaveBeenCalled();
        expect(mockNotify).not.toHaveBeenCalled();
    });

    it('opens a critical dns_change with both NS sets and notifies once', async () => {
        mockNsHosts['acme.example'] = ['evil.attacker.example'];
        mockDomainsSelect.data = [DOMAIN({ dns_baseline: { nameservers: ['ns1.example'], observedAt: '2026-10-26T00:00:00Z' } })];

        const stats = await runDnsSweep(new Date('2026-10-27T12:00:00Z'));

        expect(stats.flagged).toBe(1);
        expect(mockOpenOrUpdate).toHaveBeenCalledWith(expect.objectContaining({
            domainId: 'dom_1',
            type: 'dns_change',
            severity: 'critical',
            details: {
                previous_nameservers: ['ns1.example'],
                current_nameservers: ['evil.attacker.example'],
            },
        }));
        expect(mockNotify).toHaveBeenCalledTimes(1);
        expect(mockNotify.mock.calls[0][0]).toMatchObject({ event: 'opened', incident: { type: 'dns_change', severity: 'critical' } });
    });

    it('does not re-alert when the dns_change incident is already open', async () => {
        mockNsHosts['acme.example'] = ['evil.attacker.example'];
        mockDomainsSelect.data = [DOMAIN({ dns_baseline: { nameservers: ['ns1.example'], observedAt: '2026-10-26T00:00:00Z' } })];
        mockOpenOrUpdate.mockResolvedValue({ id: 'inc_1', isNew: false, occurrenceCount: 2 });

        await runDnsSweep(new Date('2026-10-27T12:00:00Z'));

        expect(mockOpenOrUpdate).toHaveBeenCalledTimes(1);
        expect(mockNotify).not.toHaveBeenCalled();
    });

    it('recovers the incident (and notifies the recovery) when NS moves back', async () => {
        mockNsHosts['acme.example'] = ['ns1.example'];
        mockDomainsSelect.data = [DOMAIN({ dns_baseline: { nameservers: ['ns1.example'], observedAt: '2026-10-26T00:00:00Z' } })];
        mockResolveOpen.mockResolvedValue({ resolved: true, id: 'inc_9' });

        const stats = await runDnsSweep(new Date('2026-10-27T12:00:00Z'));

        expect(stats.recovered).toBe(1);
        expect(mockResolveOpen).toHaveBeenCalledWith({ domainId: 'dom_1', type: 'dns_change' });
        expect(mockNotify).toHaveBeenCalledTimes(1);
        expect(mockNotify.mock.calls[0][0].event).toBe('resolved');
        expect(mockOpenOrUpdate).not.toHaveBeenCalled();
    });

    it('stays quiet when NS is unchanged and nothing is open', async () => {
        mockNsHosts['acme.example'] = ['ns1.example'];
        mockDomainsSelect.data = [DOMAIN({ dns_baseline: { nameservers: ['ns1.example'], observedAt: '2026-10-26T00:00:00Z' } })];

        const stats = await runDnsSweep(new Date('2026-10-27T12:00:00Z'));

        expect(stats.flagged).toBe(0);
        expect(stats.recovered).toBe(0);
        expect(mockResolveOpen).toHaveBeenCalledTimes(1); // attempt is cheap; nothing resolved
        expect(mockNotify).not.toHaveBeenCalled();
    });

    it('skips a domain whose NS resolution fails — a blip is not evidence', async () => {
        mockNsHosts['acme.example'] = 'FAIL';
        mockDomainsSelect.data = [DOMAIN({ dns_baseline: { nameservers: ['ns1.example'], observedAt: '2026-10-26T00:00:00Z' } })];

        const stats = await runDnsSweep(new Date('2026-10-27T12:00:00Z'));

        expect(stats.observed).toBe(0);
        expect(mockOpenOrUpdate).not.toHaveBeenCalled();
        expect(mockUpdatePatches).toHaveLength(0);
    });
});
