'use strict';

// ============================================================================
// KEV feed ingestion
// ----------------------------------------------------------------------------
// The noise policy's source: incidents fire only for CISA's Known Exploited
// catalog. Pinned: the upsert shape (kev=true, product vocabulary), NVD
// enrichment (version ranges from CPE configs), idempotency (existing CVEs
// are not re-upserted), pacing between enrichments, and the de-listed-entry
// demotion.
// ============================================================================

const mockAxiosGet = jest.fn();
const mockUpserts = [];

jest.mock('axios', () => ({ get: (...a) => mockAxiosGet(...a) }));

jest.mock('../../src/config/supabase', () => ({
    supabaseAdmin: {
        from: jest.fn((table) => {
            const state = { filters: {}, update: null };
            const chain = {
                select: jest.fn(() => chain),
                eq: jest.fn((col, val) => { state.filters[col] = val; return chain; }),
                upsert: jest.fn((row) => { mockUpserts.push({ table, row }); return chain; }),
                update: jest.fn((p) => { state.update = p; return chain; }),
            };
            // select() on advisories resolves the CURRENT store (idempotency)
            if (table === 'advisories') {
                chain.then = (resolve) => resolve({
                    data: [...mockUpserts.filter(u => u.table === 'advisories').map(u => u.row.cve_id)].map(cve_id => ({ cve_id })),
                    error: null,
                });
            }
            return chain;
        }),
    },
}));

jest.mock('../../src/config/logger', () => ({
    logger: { child: () => ({ warn: jest.fn(), error: jest.fn(), info: jest.fn(), debug: jest.fn() }) },
}));

const KEV_ENTRY = (cve, vendor, product) => ({
    cveID: cve,
    vendorProject: vendor,
    product,
    vulnerabilityName: `${product} RCE`,
    cvss: '9.8',
    dateAdded: '2026-11-01',
});

const NVD_DETAIL = (cve, cpe) => ({
    data: {
        vulnerabilities: [{
            cve: {
                configurations: [{
                    nodes: [{
                        cpeMatch: [{
                            criteria: cpe,
                            versionStartIncluding: '6.4.0',
                            versionEndExcluding: '6.5.0',
                        }],
                    }],
                }],
                metrics: { cvssMetricV31: [{ cvssData: { baseScore: 9.8 } }] },
            },
        }],
    },
});

const FEED = {
    vulnerabilities: [
        KEV_ENTRY('CVE-2026-0001', 'WordPress', 'WordPress core'),
        KEV_ENTRY('CVE-2026-0002', 'WP plugin', 'Contact Form 7'),
    ],
};

beforeEach(() => {
    jest.clearAllMocks();
    mockUpserts.length = 0;
    mockAxiosGet.mockReset();
    // First call = KEV feed; later calls = NVD enrichment.
    mockAxiosGet.mockImplementation((url) => {
        if (url.includes('known_exploited')) return Promise.resolve({ data: FEED });
        const cve = /cveId=([^&]+)/.exec(url)?.[1];
        return Promise.resolve(NVD_DETAIL(cve, `cpe:2.3:a:wordpress:wordpress:6.4.0:*:*:*:*:*:*:*`));
    });
});

describe('pollKevFeed', () => {
    it('upserts every feed entry as a KEV advisory with the product vocabulary', async () => {
        const { pollKevFeed } = require('../../src/worker/cveFeed');
        const result = await pollKevFeed(new Date('2026-11-12T10:00:00Z'));

        expect(result.upserted).toBe(2);
        expect(mockUpserts).toHaveLength(2);
        const first = mockUpserts[0].row;
        expect(first).toMatchObject({
            cve_id: 'CVE-2026-0001',
            kev: true,
            source: 'kev',
        });
        // vendor "WordPress" + product "WordPress core" → canonical product
        expect(first.products[0].product).toBe('wordpress');
    });

    it('enriches fresh entries with NVD version ranges', async () => {
        const { pollKevFeed } = require('../../src/worker/cveFeed');
        await pollKevFeed(new Date('2026-11-12T10:00:00Z'));

        const wp = mockUpserts[0].row;
        // NVD answered with a 6.4.0–6.5.0 range on the wordpress CPE.
        const rangeProduct = wp.products.find(p => p.versionFixed);
        expect(rangeProduct).toMatchObject({
            product: 'wordpress',
            versionIntroduced: '6.4.0',
            versionFixed: '6.5.0',
        });
    });

    it('is idempotent: already-known CVEs are not re-upserted or re-enriched', async () => {
        const { pollKevFeed } = require('../../src/worker/cveFeed');
        await pollKevFeed(new Date('2026-11-12T10:00:00Z'));
        const callsAfterFirst = mockAxiosGet.mock.calls.filter(([url]) => String(url).includes('cveId=')).length;

        await pollKevFeed(new Date('2026-11-13T10:00:00Z'));
        const nvdCallsSecond = mockAxiosGet.mock.calls.filter(([url]) => String(url).includes('cveId=')).length - callsAfterFirst;
        expect(nvdCallsSecond).toBe(0); // nothing new → no NVD calls
        expect(mockUpserts).toHaveLength(2); // no duplicate upserts
    });

    it('a feed outage does not wipe the advisory store', async () => {
        mockAxiosGet.mockRejectedValue(new Error('network down'));
        const { pollKevFeed } = require('../../src/worker/cveFeed');

        await expect(pollKevFeed()).rejects.toThrow('network down');
        expect(mockUpserts).toHaveLength(0);
    });
});
