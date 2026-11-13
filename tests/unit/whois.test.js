'use strict';

// ============================================================================
// WHOIS monitor — client parsing and sweep decisions
// ----------------------------------------------------------------------------
// The protocol client is faked at the socket layer: a fake `net.connect`
// answers each server from a canned map, so the referral chain (IANA →
// registry → registrar) is exercised as-is. The sweep assertions pin the
// same lifecycle decisions the DNS monitor makes, plus the two things unique
// to WHOIS: expiry lapses are observable and auto-resolve, and the baseline
// advances past a flagged change so the same change is never re-detected.
// ============================================================================

process.env.WHOIS_QUERY_DELAY_MS = '0';

const mockUpdatePatches = [];
const mockDomainsSelect = { data: [], error: null };

// server → answer text, read at connect time.
const mockWhoisAnswers = {};

jest.mock('net', () => {
    const actual = jest.requireActual('net');
    return {
        ...actual,
        connect: jest.fn((port, host, onConnect) => {
            const listeners = {};
            const socket = {
                write: jest.fn(() => {
                    process.nextTick(() => {
                        const answer = mockWhoisAnswers[host] || '';
                        listeners.data?.(answer);
                        listeners.close?.();
                    });
                }),
                setEncoding: jest.fn(),
                on: jest.fn((event, fn) => { listeners[event] = fn; }),
                destroy: jest.fn(),
            };
            process.nextTick(() => onConnect?.());
            return socket;
        }),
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
    AUTO_RESOLVING_TYPES: new Set(['downtime', 'ssl_warning', 'ssl_expiry', 'dns_change', 'domain_expiry']),
}));

jest.mock('../../src/alerts/dispatch', () => ({
    notifyIncident: (...a) => mockNotify(...a),
}));

const { observeWhois, runWhoisSweep, parseWhois, __whoisServerCache } = require('../../src/worker/whois');

const VERISIGN_RDFF = [
    'Domain Name: ACME.EXAMPLE',
    'Registry Expiry Date: 2027-01-01T04:00:00Z',
    'Registrar: Old Registrar, Inc.',
    'Domain Status: clientTransferProhibited https://icann.org/epp#clientTransferProhibited',
    'Registrar WHOIS Server: whois.registrar.example',
    '>>> Last update of whois database: 2026-10-27T00:00:00Z <<<',
].join('\n');

const REGISTRAR_RDFF = [
    'Domain Name: ACME.EXAMPLE',
    'Registry Expiry Date: 2027-01-01T04:00:00Z',
    'Registrar: Old Registrar, Inc.',
    'Domain Status: clientTransferProhibited https://icann.org/epp#clientTransferProhibited',
].join('\n');

function seedChain(tld, registryServer, registryAnswer, registrarAnswer) {
    __whoisServerCache.set(tld, registryServer);
    mockWhoisAnswers[registryServer] = registryAnswer;
    if (registrarAnswer !== undefined) mockWhoisAnswers['whois.registrar.example'] = registrarAnswer;
}

const DOMAIN = (overrides = {}) => ({
    id: 'dom_1',
    url: 'https://acme.example/',
    workspace_id: 'ws_1',
    whois_baseline: null,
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
    seedChain('example', 'whois.verisign.example', VERISIGN_RDFF, REGISTRAR_RDFF);
});

describe('parseWhois', () => {
    it('reads RDFF expiry, registrar and statuses (URL suffix stripped)', () => {
        const parsed = parseWhois(VERISIGN_RDFF);
        expect(parsed.expiresAt).toBe('2027-01-01T04:00:00.000Z');
        expect(parsed.registrar).toBe('Old Registrar, Inc.');
        expect(parsed.statuses).toEqual(['clientTransferProhibited']);
        expect(parsed.referral).toBe('whois.registrar.example');
    });

    it('reads ccTLD formats (expire:, paid-till:)', () => {
        expect(parseWhois('expire: 01.03.2027\n').expiresAt).toBeTruthy();
        expect(parseWhois('paid-till: 2027-03-01T00:00:00Z\n').expiresAt).toBeTruthy();
    });

    it('returns null for a rate-limit refusal or empty answer', () => {
        expect(parseWhois('')).toBeNull();
        expect(parseWhois('Your connection limit exceeded')).toBeNull();
    });
});

describe('observeWhois', () => {
    it('follows the registry referral and keeps the fullest answer', async () => {
        // Registry answer carries a referral; the registrar answer carries the
        // authoritative copy. Both agree here.
        const observed = await observeWhois('acme.example');
        expect(observed).toMatchObject({
            registrar: 'Old Registrar, Inc.',
            expiresAt: '2027-01-01T04:00:00.000Z',
        });
        expect(observed.statuses).toContain('clientTransferProhibited');
    });

    it('returns null when the TLD has no port-43 WHOIS', async () => {
        __whoisServerCache.set('nowhois', null);
        expect(await observeWhois('acme.nowhois')).toBeNull();
    });
});

describe('runWhoisSweep', () => {
    it('stores a baseline on first observation without flagging anything', async () => {
        mockDomainsSelect.data = [DOMAIN()];

        const stats = await runWhoisSweep(new Date('2026-10-27T02:00:00Z'));

        expect(stats.observed).toBe(1);
        expect(stats.flagged).toBe(0);
        expect(stats.changed).toBe(0);
        expect(mockUpdatePatches[0]).toEqual({
            whois_baseline: {
                registrar: 'Old Registrar, Inc.',
                statuses: ['clientTransferProhibited'],
                expiry: '2027-01-01T04:00:00.000Z',
                observedAt: '2026-10-27T02:00:00.000Z',
            },
        });
        expect(mockOpenOrUpdate).not.toHaveBeenCalled();
    });

    it('warns (medium) when registration expires inside the warning window', async () => {
        const soon = new Date(Date.now() + 10 * 86400000).toISOString();
        seedChain('example', 'whois.verisign.example', VERISIGN_RDFF.replace('2027-01-01T04:00:00Z', soon), REGISTRAR_RDFF.replace('2027-01-01T04:00:00Z', soon));
        mockDomainsSelect.data = [DOMAIN({ whois_baseline: { registrar: 'Old Registrar, Inc.', statuses: ['clientTransferProhibited'], expiry: soon, observedAt: '2026-10-26T02:00:00Z' } })];

        const stats = await runWhoisSweep(new Date());

        expect(stats.flagged).toBe(1);
        expect(mockOpenOrUpdate).toHaveBeenCalledWith(expect.objectContaining({
            type: 'domain_expiry', severity: 'medium',
            details: expect.objectContaining({ expired: false }),
        }));
        expect(mockNotify).toHaveBeenCalledTimes(1);
    });

    it('escalates to critical once the domain has lapsed', async () => {
        const past = new Date(Date.now() - 3 * 86400000).toISOString();
        seedChain('example', 'whois.verisign.example', VERISIGN_RDFF.replace('2027-01-01T04:00:00Z', past), REGISTRAR_RDFF.replace('2027-01-01T04:00:00Z', past));
        mockDomainsSelect.data = [DOMAIN({ whois_baseline: { registrar: 'Old Registrar, Inc.', statuses: [], expiry: past, observedAt: '2026-10-26T02:00:00Z' } })];

        await runWhoisSweep(new Date());

        expect(mockOpenOrUpdate).toHaveBeenCalledWith(expect.objectContaining({
            type: 'domain_expiry', severity: 'critical',
            details: expect.objectContaining({ expired: true }),
        }));
    });

    it('auto-resolves the expiry incident when renewal pushes past the window', async () => {
        const renewed = new Date(Date.now() + 300 * 86400000).toISOString();
        seedChain('example', 'whois.verisign.example', VERISIGN_RDFF.replace('2027-01-01T04:00:00Z', renewed), REGISTRAR_RDFF.replace('2027-01-01T04:00:00Z', renewed));
        mockDomainsSelect.data = [DOMAIN({ whois_baseline: { registrar: 'Old Registrar, Inc.', statuses: [], expiry: renewed, observedAt: '2026-10-26T02:00:00Z' } })];
        mockResolveOpen.mockResolvedValue({ resolved: true, id: 'inc_5' });

        const stats = await runWhoisSweep(new Date());

        expect(stats.recovered).toBe(1);
        expect(mockResolveOpen).toHaveBeenCalledWith({ domainId: 'dom_1', type: 'domain_expiry' });
        expect(mockNotify.mock.calls[0][0].event).toBe('resolved');
    });

    it('flags a registrar change and does not re-detect it next sweep', async () => {
        seedChain('example', 'whois.verisign.example', VERISIGN_RDFF.replace('Old Registrar, Inc.', 'New Registrar LLC'), REGISTRAR_RDFF.replace('Old Registrar, Inc.', 'New Registrar LLC'));
        mockDomainsSelect.data = [DOMAIN({ whois_baseline: { registrar: 'Old Registrar, Inc.', statuses: ['clientTransferProhibited'], expiry: '2027-01-01T04:00:00.000Z', observedAt: '2026-10-26T02:00:00Z' } })];

        const stats = await runWhoisSweep(new Date());

        expect(stats.changed).toBe(1);
        expect(mockOpenOrUpdate).toHaveBeenCalledWith(expect.objectContaining({
            type: 'whois_change', severity: 'critical',
            details: expect.objectContaining({
                previous: expect.objectContaining({ registrar: 'Old Registrar, Inc.' }),
                current: expect.objectContaining({ registrar: 'New Registrar LLC' }),
            }),
        }));
        expect(mockNotify).toHaveBeenCalledTimes(1);
        // The baseline did NOT advance past the flag (evidence preservation):
        // the pre-change reference stays until the operator accepts.
        expect(mockUpdatePatches).toHaveLength(0);

        // Second sweep while the change sits open: folds into the same
        // incident (no re-alert), evidence still reference → now.
        mockOpenOrUpdate.mockClear();
        mockNotify.mockClear();
        mockOpenOrUpdate.mockResolvedValue({ id: 'inc_1', isNew: false, occurrenceCount: 2, severityRaised: false });
        mockDomainsSelect.data = [DOMAIN({ whois_baseline: { registrar: 'Old Registrar, Inc.', statuses: ['clientTransferProhibited'], expiry: '2027-01-01T04:00:00.000Z', observedAt: '2026-10-26T02:00:00Z' } })];
        const second = await runWhoisSweep(new Date());
        expect(second.changed).toBe(0);
        expect(mockOpenOrUpdate).toHaveBeenCalledTimes(1);
        expect(mockOpenOrUpdate).toHaveBeenCalledWith(expect.objectContaining({
            details: expect.objectContaining({
                previous: expect.objectContaining({ registrar: 'Old Registrar, Inc.' }),
            }),
        }));
        expect(mockNotify).not.toHaveBeenCalled();
    });

    it('skips a refused answer without touching the baseline', async () => {
        seedChain('example', 'whois.verisign.example', 'Your connection limit exceeded', undefined);
        mockDomainsSelect.data = [DOMAIN({ whois_baseline: { registrar: 'Old Registrar, Inc.', statuses: [], expiry: null, observedAt: '2026-10-26T02:00:00Z' } })];

        const stats = await runWhoisSweep(new Date());

        expect(stats.skipped).toBe(1);
        expect(stats.observed).toBe(0);
        expect(mockUpdatePatches).toHaveLength(0);
        expect(mockOpenOrUpdate).not.toHaveBeenCalled();
    });
});
