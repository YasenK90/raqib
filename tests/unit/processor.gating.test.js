'use strict';

// ============================================================================
// The processor's alert gating
// ----------------------------------------------------------------------------
// This closes the coverage gap recorded in PR #2: processor.js decides whether a
// human is told about an incident, and until now that decision was verified only
// by reading it. Everything it depends on is tested at its own module boundary —
// the `isNew` contract, the policy scoring, the dispatcher's suppression — but
// nothing checked that the processor *uses* them correctly, which is where a
// silent regression would actually live.
//
// The delays are set before the module loads because it reads them once at import
// time. Without that, the downtime double-tap alone would hold each test for 30s.
process.env.DOUBLE_TAP_DELAY_MS = '1';
process.env.CONTENT_RECHECK_DELAY_MS = '1';
process.env.DEFACEMENT_THRESHOLD = '40';

const mockHttpGet = jest.fn();
const mockCapturePage = jest.fn();
const mockComputeHash = jest.fn();
const mockCompareHashes = jest.fn();
const mockCompareContent = jest.fn();
const mockAssess = jest.fn();
const mockConfirmSignals = jest.fn();
const mockNotifyIncident = jest.fn();
const mockOpenOrUpdate = jest.fn();
const mockResolveOpen = jest.fn();
const mockUpload = jest.fn();
const mockValidateTargetUrl = jest.fn();
const mockDomainUpdate = jest.fn();
const mockLoadBaselineState = jest.fn();

// Only `http` is exercised: the URLs under test are http://, so the TLS branch is
// skipped entirely. SSL resolution is covered in incidents.lifecycle.test.js.
jest.mock('http', () => ({ get: (...args) => mockHttpGet(...args) }));
jest.mock('https', () => ({ get: jest.fn() }));

jest.mock('bullmq', () => ({ Worker: jest.fn() }));
jest.mock('../../src/worker/queue', () => ({
    createRedisConnection: jest.fn(),
    QUEUE_NAME: 'domain-checks'
}));

jest.mock('../../src/worker/ssrf', () => ({
    validateTargetUrl: (...args) => mockValidateTargetUrl(...args)
}));
jest.mock('../../src/worker/puppeteer', () => ({
    capturePage: (...args) => mockCapturePage(...args)
}));
jest.mock('../../src/worker/image', () => ({
    decodePngToRgba: () => Promise.resolve({ rgba: Buffer.alloc(1280 * 720 * 4), width: 1280, height: 720 })
}));
jest.mock('../../src/native/index', () => ({
    computeHash: (...args) => mockComputeHash(...args),
    compareHashes: (...args) => mockCompareHashes(...args)
}));
jest.mock('../../src/worker/content', () => ({
    fingerprint: jest.fn(() => ({ version: 1, textHash: 'fp' })),
    compare: (...args) => mockCompareContent(...args)
}));
jest.mock('../../src/worker/contentPolicy', () => ({
    assess: (...args) => mockAssess(...args),
    confirmSignals: (...args) => mockConfirmSignals(...args)
}));
jest.mock('../../src/alerts/dispatch', () => ({
    notifyIncident: (...args) => mockNotifyIncident(...args)
}));
jest.mock('../../src/worker/incidents', () => ({
    openOrUpdateIncident: (...args) => mockOpenOrUpdate(...args),
    resolveOpenIncident: (...args) => mockResolveOpen(...args)
}));
jest.mock('../../src/storage/screenshots', () => ({
    BUCKETS: { BASELINES: 'baselines', INCIDENTS: 'incidents' },
    incidentPath: () => 'ws/dom/1.png',
    baselinePath: () => 'ws/dom/1.png',
    uploadScreenshot: (...args) => mockUpload(...args)
}));

jest.mock('../../src/config/supabase', () => ({
    supabaseAdmin: {
        from: () => {
            const chain = {};
            chain.select = jest.fn(() => chain);
            chain.eq = jest.fn(() => chain);
            chain.update = jest.fn((patch) => { mockDomainUpdate(patch); return chain; });
            chain.maybeSingle = jest.fn(() => Promise.resolve(mockLoadBaselineState()));
            chain.then = (resolve) => resolve({ data: null, error: null });
            return chain;
        }
    }
}));

const { checkDomain } = require('../../src/worker/processor');

const log = {
    debug: jest.fn(), info: jest.fn(), warn: jest.fn(), error: jest.fn()
};

const JOB = {
    domainId: 'dom_1',
    url: 'http://acme.example/',
    workspaceId: 'ws_1',
    baselineHash: 'aaaaaaaaaaaaaaaa',
    consecutiveFailures: 0
};

/** Make the HTTP probe answer with `status`, for every attempt. */
function httpResponds(status) {
    mockHttpGet.mockImplementation((url, opts, cb) => {
        cb({ statusCode: status, headers: {}, resume: jest.fn() });
        return { on: jest.fn(), destroy: jest.fn() };
    });
}

const QUIET = { shouldAlert: false, severity: null, requiresRecheck: false, codes: [], signals: [], score: 0, threshold: 6 };

beforeEach(() => {
    jest.clearAllMocks();

    mockValidateTargetUrl.mockResolvedValue({ resolvedIPs: ['93.184.216.34'] });
    mockCapturePage.mockResolvedValue({
        screenshot: Buffer.from('png'), html: '<html></html>',
        finalUrl: 'http://acme.example/', dom: { title: 'Acme' }
    });
    mockComputeHash.mockReturnValue('bbbbbbbbbbbbbbbb');
    mockCompareHashes.mockReturnValue({ variance: 2.1, isDefaced: false });
    mockCompareContent.mockReturnValue([]);
    mockAssess.mockReturnValue(QUIET);
    mockUpload.mockResolvedValue({ ok: true, path: 'ws/dom/1.png' });
    mockOpenOrUpdate.mockResolvedValue({ id: 'inc_1', isNew: true, occurrenceCount: 1 });
    mockResolveOpen.mockResolvedValue({ resolved: false, id: null });
    mockNotifyIncident.mockResolvedValue({ notified: true, reason: 'ok', channels: ['email'], failures: [] });
    mockLoadBaselineState.mockReturnValue({ data: { baseline_content: { version: 1 }, baseline_hash: 'aaaaaaaaaaaaaaaa' }, error: null });
    httpResponds(200);
});

describe('checkDomain — downtime', () => {
    it('opens an incident and alerts once when a domain is confirmed down', async () => {
        httpResponds(503);

        const result = await checkDomain(JOB, log);

        expect(result.status).toBe('down');
        expect(mockOpenOrUpdate).toHaveBeenCalledWith(expect.objectContaining({ type: 'downtime' }));
        expect(mockNotifyIncident).toHaveBeenCalledTimes(1);
        expect(mockNotifyIncident).toHaveBeenCalledWith(expect.objectContaining({
            incident: expect.objectContaining({ id: 'inc_1', type: 'downtime', status: 'open' })
        }));
    });

    it('does not alert again while the same outage continues', async () => {
        // The gate that turned 288 emails into one.
        httpResponds(503);
        mockOpenOrUpdate.mockResolvedValue({ id: 'inc_1', isNew: false, occurrenceCount: 42 });

        await checkDomain(JOB, log);

        expect(mockOpenOrUpdate).toHaveBeenCalled();
        expect(mockNotifyIncident).not.toHaveBeenCalled();
    });

    it('retries before believing a domain is down', async () => {
        httpResponds(503);
        await checkDomain(JOB, log);
        expect(mockHttpGet).toHaveBeenCalledTimes(2);
    });

    it('does not capture a page for a domain that is down', async () => {
        httpResponds(503);
        await checkDomain(JOB, log);
        expect(mockCapturePage).not.toHaveBeenCalled();
    });
});

describe('checkDomain — recovery', () => {
    it('closes the downtime incident and sends one recovery notification', async () => {
        mockResolveOpen.mockImplementation(({ type }) =>
            Promise.resolve(type === 'downtime' ? { resolved: true, id: 'inc_1' } : { resolved: false, id: null })
        );

        const result = await checkDomain(JOB, log);

        expect(result.status).toBe('healthy');
        expect(mockResolveOpen).toHaveBeenCalledWith(expect.objectContaining({ type: 'downtime' }));
        expect(mockNotifyIncident).toHaveBeenCalledWith(expect.objectContaining({
            event: 'resolved',
            incident: expect.objectContaining({ id: 'inc_1', type: 'downtime' })
        }));
    });

    it('says nothing when there was no open incident to close', async () => {
        await checkDomain(JOB, log);
        expect(mockNotifyIncident).not.toHaveBeenCalled();
    });
});

describe('checkDomain — visual defacement', () => {
    it('raises a critical incident and names the detector', async () => {
        mockCompareHashes.mockReturnValue({ variance: 61.4, isDefaced: true });

        const result = await checkDomain(JOB, log);

        expect(result.status).toBe('defaced');
        expect(mockOpenOrUpdate).toHaveBeenCalledWith(expect.objectContaining({
            type: 'defacement',
            severity: 'critical',
            details: expect.objectContaining({ detected_by: ['visual_hash'] })
        }));
        expect(mockNotifyIncident).toHaveBeenCalledTimes(1);
    });

    it('does not alert again while the page stays defaced', async () => {
        mockCompareHashes.mockReturnValue({ variance: 61.4, isDefaced: true });
        mockOpenOrUpdate.mockResolvedValue({ id: 'inc_1', isNew: false, occurrenceCount: 12 });

        await checkDomain(JOB, log);

        expect(mockNotifyIncident).not.toHaveBeenCalled();
    });

    it('passes the screenshot along so WhatsApp has something to send', async () => {
        mockCompareHashes.mockReturnValue({ variance: 61.4, isDefaced: true });
        await checkDomain(JOB, log);
        expect(mockNotifyIncident).toHaveBeenCalledWith(
            expect.objectContaining({ screenshot: expect.any(Buffer) })
        );
    });
});

describe('checkDomain — content detection', () => {
    const HIGH = {
        shouldAlert: true, severity: 'high', requiresRecheck: false,
        codes: ['hidden_link_block'], signals: [{ code: 'hidden_link_block', confidence: 'high' }],
        score: 6, threshold: 6
    };
    const WEAK = {
        shouldAlert: true, severity: 'high', requiresRecheck: true,
        codes: ['text_similarity_drop', 'external_domain_added'], signals: [],
        score: 6, threshold: 6
    };

    it('alerts immediately on a high-confidence signal, with one page load', async () => {
        mockCompareContent.mockReturnValue([{ code: 'hidden_link_block', confidence: 'high' }]);
        mockAssess.mockReturnValue(HIGH);

        const result = await checkDomain(JOB, log);

        expect(result.status).toBe('defaced');
        expect(mockCapturePage).toHaveBeenCalledTimes(1);
        expect(mockOpenOrUpdate).toHaveBeenCalledWith(expect.objectContaining({
            severity: 'high',
            details: expect.objectContaining({
                detected_by: ['content'],
                signals: HIGH.signals
            })
        }));
    });

    it('recaptures before alerting when the case rests on weak evidence', async () => {
        mockCompareContent.mockReturnValue([{ code: 'text_similarity_drop', confidence: 'medium' }]);
        mockAssess.mockReturnValueOnce(WEAK).mockReturnValueOnce(HIGH);
        mockConfirmSignals.mockReturnValue([{ code: 'hidden_link_block', confidence: 'high' }]);

        await checkDomain(JOB, log);

        expect(mockCapturePage).toHaveBeenCalledTimes(2);
        expect(mockConfirmSignals).toHaveBeenCalled();
        expect(mockOpenOrUpdate).toHaveBeenCalled();
    });

    it('stays quiet when the change did not survive the recheck', async () => {
        // A carousel or an ad rotation, which is the common case.
        mockCompareContent.mockReturnValue([{ code: 'text_similarity_drop', confidence: 'medium' }]);
        mockAssess.mockReturnValueOnce(WEAK).mockReturnValueOnce(QUIET);
        mockConfirmSignals.mockReturnValue([]);

        const result = await checkDomain(JOB, log);

        expect(result.status).toBe('healthy');
        expect(mockOpenOrUpdate).not.toHaveBeenCalled();
        expect(mockNotifyIncident).not.toHaveBeenCalled();
    });

    it('does not alert on unconfirmed signals when the recheck itself fails', async () => {
        mockCompareContent.mockReturnValue([{ code: 'text_similarity_drop', confidence: 'medium' }]);
        mockAssess.mockReturnValueOnce(WEAK).mockReturnValue(QUIET);
        mockCapturePage
            .mockResolvedValueOnce({
                screenshot: Buffer.from('png'), html: '', finalUrl: 'http://acme.example/', dom: { title: 'Acme' }
            })
            .mockRejectedValueOnce(new Error('Navigation timeout'));

        const result = await checkDomain(JOB, log);

        expect(result.status).toBe('healthy');
        expect(mockOpenOrUpdate).not.toHaveBeenCalled();
    });

    it('keeps critical when the visual hash fires alongside content signals', async () => {
        mockCompareHashes.mockReturnValue({ variance: 61.4, isDefaced: true });
        mockCompareContent.mockReturnValue([{ code: 'hidden_link_block', confidence: 'high' }]);
        mockAssess.mockReturnValue(HIGH);

        await checkDomain(JOB, log);

        expect(mockOpenOrUpdate).toHaveBeenCalledWith(expect.objectContaining({
            severity: 'critical',
            details: expect.objectContaining({ detected_by: ['visual_hash', 'content'] })
        }));
    });
});

describe('checkDomain — baseline and failure paths', () => {
    it('writes both baselines on a first check and raises nothing', async () => {
        mockLoadBaselineState.mockReturnValue({ data: { baseline_content: null, baseline_hash: null }, error: null });
        const result = await checkDomain({ ...JOB }, log);

        expect(result.status).toBe('baseline_set');
        expect(mockDomainUpdate).toHaveBeenCalledWith(expect.objectContaining({
            baseline_hash: 'bbbbbbbbbbbbbbbb',
            baseline_content: expect.objectContaining({ version: 1 }),
            baseline_content_at: expect.any(String)
        }));
        expect(mockOpenOrUpdate).not.toHaveBeenCalled();
        expect(mockNotifyIncident).not.toHaveBeenCalled();
    });

    it('treats a failed page capture as inconclusive, not as a defacement', async () => {
        mockCapturePage.mockRejectedValue(new Error('renderer crashed'));

        const result = await checkDomain(JOB, log);

        expect(result.status).toBe('visual_error');
        expect(mockOpenOrUpdate).not.toHaveBeenCalled();
        expect(mockNotifyIncident).not.toHaveBeenCalled();
    });

    it('never reaches the network when SSRF validation rejects the target', async () => {
        mockValidateTargetUrl.mockRejectedValue(new Error('resolves to a private address'));

        const result = await checkDomain(JOB, log);

        expect(result.status).toBe('ssrf_blocked');
        expect(mockHttpGet).not.toHaveBeenCalled();
        expect(mockCapturePage).not.toHaveBeenCalled();
    });

    it('compares no content when the domain has no content baseline yet', async () => {
        mockLoadBaselineState.mockReturnValue({ data: { baseline_content: null }, error: null });

        await checkDomain(JOB, log);

        expect(mockCompareContent).not.toHaveBeenCalled();
    });
});
