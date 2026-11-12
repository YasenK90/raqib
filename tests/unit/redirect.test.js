'use strict';

// ============================================================================
// httpCheck redirect handling (T-2)
// ----------------------------------------------------------------------------
// Node core does not follow redirects — and a 30x previously counted as UP
// while the pinned-IP lookup covered only the first hop: an open redirect on
// the monitored host aimed the "up" verdict at an unvalidated destination.
// Now each hop is followed manually, re-resolved through the SSRF blocklist,
// and pinned. Pinned here: chain following, the blocked-target stop, the
// too-long stop, the bare-3xx stop, and honest 200s.
// ============================================================================

const http = require('http');
const https = require('https');

const mockGet = jest.fn();

jest.mock('http', () => ({ get: (...a) => mockGet(...a) }));
jest.mock('https', () => ({ get: (...a) => mockGet(...a) }));

// The blocklist is stubbed at the resolve level: a "blocked" target throws.
jest.mock('../../src/worker/ssrf', () => ({
    validateTargetUrl: jest.fn(async (url) => {
        if (url.includes('private.example')) {
            throw new Error('SSRF blocked: resolves to restricted range.');
        }
        return { hostname: new URL(url).hostname, resolvedIPs: ['93.184.216.34'] };
    }),
}));

// processor.js pulls puppeteer (which needs a real browser at import) — mock
// it out; this test exercises only httpCheck.
jest.mock('../../src/worker/puppeteer', () => ({
    capturePage: jest.fn(),
    closeBrowser: jest.fn(),
}));
jest.mock('../../src/worker/image', () => ({ decodePngToRgba: jest.fn() }));
jest.mock('../../src/native/index', () => ({ computeHash: jest.fn() }));
jest.mock('../../src/config/logger', () => ({
    logger: { child: () => ({ warn: jest.fn(), error: jest.fn(), info: jest.fn(), debug: jest.fn() }) },
}));

const { httpCheck } = require('../../src/worker/processor');

/** Script one response per http.get call, in order. */
function scriptResponses(responses) {
    let call = 0;
    mockGet.mockImplementation((_url, _opts, cb) => {
        const r = responses[Math.min(call, responses.length - 1)];
        call += 1;
        process.nextTick(() => cb({ statusCode: r.statusCode, headers: r.headers || {}, resume: jest.fn() }));
        return { on: jest.fn(), destroy: jest.fn() };
    });
}

beforeEach(() => {
    mockGet.mockReset();
});

describe('httpCheck redirect chains', () => {
    it('follows an open redirect and reports the final 200 as up', async () => {
        scriptResponses([
            { statusCode: 302, headers: { location: 'https://acme.example/new-home' } },
            { statusCode: 200 },
        ]);

        const res = await httpCheck('https://acme.example/');

        expect(res.statusCode).toBe(200);
        expect(res.redirectError).toBeUndefined();
        // Two hops, two requests; the second aims at the redirect target.
        expect(mockGet).toHaveBeenCalledTimes(2);
        expect(mockGet.mock.calls[1][0]).toBe('https://acme.example/new-home');
    });

    it('a redirect to a private address stops the chain with redirectError', async () => {
        scriptResponses([
            { statusCode: 302, headers: { location: 'https://private.example/admin' } },
            { statusCode: 200 }, // never reached
        ]);

        const res = await httpCheck('https://acme.example/');

        expect(res.redirectError).toBe('redirect_to_private_address');
        expect(mockGet).toHaveBeenCalledTimes(1); // the chain stops at the block
    });

    it('a chain longer than 5 hops stops with redirectError', async () => {
        const responses = Array.from({ length: 10 }, (_, i) => ({
            statusCode: 302,
            headers: { location: `https://acme.example/hop-${i + 2}` },
        }));
        scriptResponses(responses);

        const res = await httpCheck('https://acme.example/');

        expect(res.redirectError).toBe('redirect_chain_too_long');
        // Initial + 5 followed hops = 6 requests, then the chain ends.
        expect(mockGet).toHaveBeenCalledTimes(6);
    });

    it('a bare 3xx with no Location is not a healthy origin', async () => {
        scriptResponses([{ statusCode: 304, headers: {} }]);

        const res = await httpCheck('https://acme.example/');

        expect(res.statusCode).toBe(304);
        expect(res.redirectError).toBe('redirect_without_location');
    });

    it('a non-redirect response settles immediately (no follow)', async () => {
        scriptResponses([{ statusCode: 500 }]);

        const res = await httpCheck('https://acme.example/');

        expect(res.statusCode).toBe(500);
        expect(res.redirectError).toBeUndefined();
        expect(mockGet).toHaveBeenCalledTimes(1);
    });
});
