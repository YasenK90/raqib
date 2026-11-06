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

const mockObservationRows = { current: [] };
jest.mock('../../src/config/supabase', () => ({
    supabaseAdmin: {
        from: jest.fn((table) => {
            // probe_observations reads must NOT fall through to the domains
            // fixture: a row with region undefined would count as a second
            // distinct region and instantly confirm single-region observations.
            if (table === 'probe_observations') {
                const state = { filters: {} };
                const chain = {
                    insert: jest.fn((rows) => {
                        mockObservationRows.current.push(...(Array.isArray(rows) ? rows : [rows]));
                        return Promise.resolve({ data: null, error: null });
                    }),
                    select: jest.fn(() => chain),
                    eq: jest.fn((col, val) => { state.filters[col] = val; return chain; }),
                    gte: jest.fn(() => chain),
                    order: jest.fn(() => chain),
                    limit: jest.fn(() => {
                        const rows = mockObservationRows.current.filter(r => (
                            (state.filters.domain_id === undefined || r.domain_id === state.filters.domain_id) &&
                            (state.filters.type === undefined || r.type === state.filters.type)
                        ));
                        return Promise.resolve({ data: rows.map(r => ({ region: r.region, observed_at: r.observed_at })), error: null });
                    }),
                };
                return chain;
            }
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
            details: expect.objectContaining({
                previous_nameservers: ['ns1.example'],
                current_nameservers: ['evil.attacker.example'],
                region: 'primary',
                confirmation_regions: ['primary'],
            }),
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

describe('dns_change corroboration (multi-region)', () => {
    beforeEach(() => {
        jest.resetModules();
        mockOpenOrUpdate.mockReset();
        mockResolveOpen.mockReset();
        mockNotify.mockReset();
        mockOpenOrUpdate.mockResolvedValue({ id: 'inc_9', isNew: true });
        mockResolveOpen.mockResolvedValue({ resolved: false });
        process.env.CHECK_REGIONS = 'primary,fra';
        process.env.REGIONS_CONFIRM_MIN = '2';
        mockObservationRows.current = [];
    });
    afterEach(() => {
        delete process.env.CHECK_REGIONS;
        delete process.env.REGIONS_CONFIRM_MIN;
    });

    function loadSweep() {
        let mod;
        jest.isolateModules(() => {
            mod = require('../../src/worker/dns');
        });
        return mod;
    }

    function seedDomain() {
        // A baseline exists so the sweep evaluates CHANGE, not first-seen.
        mockDomainsSelect.data = [DOMAIN({ dns_baseline: { nameservers: ['ns1.example'] } })];
        mockDomainsSelect.error = null;
    }

    it('a single region seeing the change does not open an incident', async () => {
        mockNsHosts['acme.example'] = ['ns1.new.example'];
        seedDomain();
        const mod = loadSweep();

        const stats = await mod.runDnsSweep();
        expect(stats.suspected).toBeGreaterThan(0);
        expect(mockOpenOrUpdate).not.toHaveBeenCalled();
        expect(mockNotify).not.toHaveBeenCalled();
    });

    it('corroboration from the second region opens the incident with confirmation regions', async () => {
        // First pass: primary observes (suspected, recorded to the durable
        // store). The sweep's region is WORKER_REGION — default primary.
        mockNsHosts['acme.example'] = ['ns1.new.example'];
        seedDomain();
        const mod = loadSweep();

        await mod.runDnsSweep();
        expect(mockOpenOrUpdate).not.toHaveBeenCalled();

        // Second pass: the primary's persisted row was actually written by a
        // DIFFERENT host's worker (fra) — corroboration is cross-host through
        // the shared DB, with nothing shared in-process.
        mockObservationRows.current.forEach(r => { r.region = 'fra'; });
        await mod.runDnsSweep();

        expect(mockOpenOrUpdate).toHaveBeenCalledTimes(1);
        const details = mockOpenOrUpdate.mock.calls[0][0].details;
        expect(details.confirmation_regions.sort()).toEqual(['fra', 'primary']);
    });
});
