'use strict';

// ============================================================================
// Custom-domain ownership verification
// ----------------------------------------------------------------------------
// The verifier is the gate that turns "this hostname points at us" into "this
// workspace controls this hostname", so the tests pin all three outcomes:
// CNAME proof, TXT proof, and — the normal state while an operator is still
// adding records — absence, which must resolve to { verified: false } rather
// than throwing or hanging past its timeout.
// ============================================================================

const mockResolveCname = jest.fn();
const mockResolveTxt = jest.fn();

jest.mock('dns', () => ({
    Resolver: jest.fn(() => ({
        setServers: jest.fn(),
        resolveCname: (d, cb) => mockResolveCname(d, cb),
        resolveTxt: (d, cb) => mockResolveTxt(d, cb),
    })),
    getServers: jest.fn(() => ['127.0.0.1']),
}));

const { verifyDomainOwnership } = require('../../src/lib/domainVerify');

// The promisified resolver calls with (domain, cb) — wrap into promises.
beforeEach(() => {
    jest.clearAllMocks();
    mockResolveCname.mockImplementation((_d, cb) => cb(new Error('ENOTFOUND')));
    mockResolveTxt.mockImplementation((_d, cb) => cb(new Error('ENOTFOUND')));
});

describe('verifyDomainOwnership', () => {
    it('verifies by CNAME pointing at the app host (case-insensitive)', async () => {
        mockResolveCname.mockImplementation((_d, cb) => cb(null, ['APP.Example.com']));

        const result = await verifyDomainOwnership({
            domain: 'status.client.com',
            appHost: 'app.example.com',
            token: 'tok',
        });

        expect(result).toEqual({ verified: true, method: 'cname' });
        // TXT is not consulted once the CNAME matches.
        expect(mockResolveTxt).not.toHaveBeenCalled();
    });

    it('verifies by TXT record when there is no CNAME', async () => {
        mockResolveTxt.mockImplementation((_d, cb) => cb(null, [
            ['something-else=1'],
            ['Sentinel-Verify=TOK'], // flat() + lowercase normalisation
        ]));

        const result = await verifyDomainOwnership({
            domain: 'status.client.com',
            appHost: 'app.example.com',
            token: 'tok',
        });

        expect(result).toEqual({ verified: true, method: 'txt' });
        // The lookup targets the underscore-prefixed verification name.
        expect(mockResolveTxt).toHaveBeenCalledWith('_sentinel-verify.status.client.com', expect.any(Function));
    });

    it('fails closed when neither record exists', async () => {
        const result = await verifyDomainOwnership({
            domain: 'status.client.com',
            appHost: 'app.example.com',
            token: 'tok',
        });

        // Absence is the normal state while records propagate — not an error.
        expect(result).toEqual({ verified: false, method: null });
    });

    it('rejects a CNAME aimed at a different host without falling back to a false TXT', async () => {
        mockResolveCname.mockImplementation((_d, cb) => cb(null, ['other-host.example']));
        mockResolveTxt.mockImplementation((_d, cb) => cb(new Error('ENOTFOUND')));

        const result = await verifyDomainOwnership({
            domain: 'status.client.com',
            appHost: 'app.example.com',
            token: 'tok',
        });

        expect(result).toEqual({ verified: false, method: null });
    });

    it('rejects a TXT token that does not match the page token', async () => {
        mockResolveTxt.mockImplementation((_d, cb) => cb(null, [['sentinel-verify=wrong-token']]));

        const result = await verifyDomainOwnership({
            domain: 'status.client.com',
            appHost: 'app.example.com',
            token: 'tok',
        });

        expect(result).toEqual({ verified: false, method: null });
    });

    it('resolves unverified (not a hang) when DNS lookups time out', async () => {
        jest.useFakeTimers();
        mockResolveCname.mockImplementation(() => { /* never calls back */ });
        mockResolveTxt.mockImplementation(() => { /* never calls back */ });

        const pending = verifyDomainOwnership({
            domain: 'status.client.com',
            appHost: 'app.example.com',
            token: 'tok',
        });
        const result = await Promise.race([
            (async () => { await jest.advanceTimersByTimeAsync(11000); return pending; })(),
        ]);

        expect(result).toEqual({ verified: false, method: null });
        jest.useRealTimers();
    });
});
