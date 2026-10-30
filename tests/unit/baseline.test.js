'use strict';

// Scenarios 10 and 11: accepting a change, and resetting a baseline, must move
// BOTH references from one capture. If they drift, an operator accepts a change
// and the very next check re-flags it — the failure mode this function exists to
// make impossible.

const mockCapturePage = jest.fn();
const mockComputeHash = jest.fn();
const mockUploadScreenshot = jest.fn();
const mockValidateTargetUrl = jest.fn();
const mockUpdate = jest.fn();
const mockEq = jest.fn();

jest.mock('../../src/worker/puppeteer', () => ({
    capturePage: (...args) => mockCapturePage(...args)
}));

jest.mock('../../src/worker/image', () => ({
    decodePngToRgba: () => Promise.resolve({ rgba: Buffer.alloc(1280 * 720 * 4), width: 1280, height: 720 })
}));

jest.mock('../../src/native/index', () => ({
    computeHash: (...args) => mockComputeHash(...args),
    compareHashes: jest.fn()
}));

jest.mock('../../src/storage/screenshots', () => ({
    BUCKETS: { BASELINES: 'baselines', INCIDENTS: 'incidents' },
    baselinePath: (ws, dom) => `${ws}/${dom}/1.png`,
    uploadScreenshot: (...args) => mockUploadScreenshot(...args)
}));

jest.mock('../../src/worker/ssrf', () => ({
    validateTargetUrl: (...args) => mockValidateTargetUrl(...args)
}));

jest.mock('../../src/config/supabase', () => ({
    supabaseAdmin: {
        from: () => ({
            update: (...args) => {
                mockUpdate(...args);
                return { eq: (...eqArgs) => { mockEq(...eqArgs); return Promise.resolve({ error: null }); } };
            }
        })
    }
}));

const { approveCurrentState } = require('../../src/worker/baseline');
const { fingerprint, compare } = require('../../src/worker/content');

const DOM = {
    title: 'Acme Corp — Redesigned',
    text: 'Acme Corp. Brand new copy after the redesign. Flanges, valves, couplings.',
    tags: ['html', 'body', 'header', 'h1', 'p', 'footer'],
    scripts: ['https://acme.example/v2/app.js'],
    iframes: [],
    links: ['https://acme.example/about'],
    hiddenLinks: [],
    forms: [{ action: 'https://acme.example/subscribe', method: 'post' }],
    canonical: 'https://acme.example/',
    robots: 'index,follow',
    finalUrl: 'https://acme.example/'
};

describe('approveCurrentState', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        mockValidateTargetUrl.mockResolvedValue({ resolvedIPs: ['93.184.216.34'] });
        mockCapturePage.mockResolvedValue({
            screenshot: Buffer.from('png'),
            html: '<html></html>',
            finalUrl: 'https://acme.example/',
            dom: DOM
        });
        mockComputeHash.mockReturnValue('aabbccddeeff0011');
        mockUploadScreenshot.mockResolvedValue({ ok: true, path: 'ws_1/dom_1/1.png' });
    });

    it('captures once and writes both baselines in a single update', async () => {
        const result = await approveCurrentState({
            domainId: 'dom_1', workspaceId: 'ws_1', url: 'https://acme.example/'
        });

        expect(mockCapturePage).toHaveBeenCalledTimes(1);
        expect(mockUpdate).toHaveBeenCalledTimes(1);

        const patch = mockUpdate.mock.calls[0][0];
        expect(patch.baseline_hash).toBe('aabbccddeeff0011');
        expect(patch.baseline_screenshot_path).toBe('ws_1/dom_1/1.png');
        expect(patch.baseline_set_at).toEqual(expect.any(String));
        expect(patch.baseline_content).toEqual(expect.objectContaining({ version: 1 }));
        expect(patch.baseline_content_at).toEqual(expect.any(String));

        expect(result.hash).toBe('aabbccddeeff0011');
        expect(result.content.version).toBe(1);
    });

    it('re-validates the URL — a domain can have been repointed since it was added', async () => {
        await approveCurrentState({ domainId: 'dom_1', workspaceId: 'ws_1', url: 'https://acme.example/' });
        expect(mockValidateTargetUrl).toHaveBeenCalledWith('https://acme.example/');
    });

    it('refuses to record a baseline it could not capture', async () => {
        mockCapturePage.mockRejectedValue(new Error('Navigation timeout'));

        await expect(approveCurrentState({
            domainId: 'dom_1', workspaceId: 'ws_1', url: 'https://acme.example/'
        })).rejects.toThrow('Navigation timeout');

        expect(mockUpdate).not.toHaveBeenCalled();
    });

    it('refuses when the URL fails SSRF validation', async () => {
        mockValidateTargetUrl.mockRejectedValue(new Error('Target resolves to a private address'));

        await expect(approveCurrentState({
            domainId: 'dom_1', workspaceId: 'ws_1', url: 'http://169.254.169.254/'
        })).rejects.toThrow(/private/);

        expect(mockCapturePage).not.toHaveBeenCalled();
        expect(mockUpdate).not.toHaveBeenCalled();
    });

    it('records a visual baseline even when DOM extraction failed', async () => {
        mockCapturePage.mockResolvedValue({
            screenshot: Buffer.from('png'), html: null, finalUrl: null, dom: null
        });

        await approveCurrentState({ domainId: 'dom_1', workspaceId: 'ws_1', url: 'https://acme.example/' });

        const patch = mockUpdate.mock.calls[0][0];
        expect(patch.baseline_hash).toBe('aabbccddeeff0011');
        // Null rather than half-built: the next check re-baselines the content side
        // instead of comparing against a fingerprint of nothing.
        expect(patch.baseline_content).toBeNull();
        expect(patch.baseline_content_at).toBeNull();
    });

    it('still writes the baseline when the screenshot upload fails', async () => {
        mockUploadScreenshot.mockResolvedValue({ ok: false, path: null, error: 'Bucket not found' });

        const result = await approveCurrentState({
            domainId: 'dom_1', workspaceId: 'ws_1', url: 'https://acme.example/'
        });

        expect(mockUpdate).toHaveBeenCalledTimes(1);
        expect(result.evidenceError).toMatch(/Bucket not found/);
        expect(result.hash).toBe('aabbccddeeff0011');
    });
});

describe('approveCurrentState — the next check must not re-trigger', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        mockValidateTargetUrl.mockResolvedValue({ resolvedIPs: ['93.184.216.34'] });
        mockCapturePage.mockResolvedValue({
            screenshot: Buffer.from('png'),
            html: '<html></html>',
            finalUrl: 'https://acme.example/',
            dom: DOM
        });
        mockComputeHash.mockReturnValue('aabbccddeeff0011');
        mockUploadScreenshot.mockResolvedValue({ ok: true, path: 'ws_1/dom_1/1.png' });
    });

    it('stores content that yields no signals against the same page', async () => {
        const { content } = await approveCurrentState({
            domainId: 'dom_1', workspaceId: 'ws_1', url: 'https://acme.example/'
        });

        // The very next check sees the same page. Nothing may fire, or accepting a
        // change would be pointless.
        const nextCheck = fingerprint(DOM, { finalUrl: DOM.finalUrl });
        expect(compare(content, nextCheck)).toEqual([]);
    });

    it('stores a hash that the next check will match', async () => {
        const { hash } = await approveCurrentState({
            domainId: 'dom_1', workspaceId: 'ws_1', url: 'https://acme.example/'
        });
        expect(hash).toBe(mockComputeHash());
    });
});
