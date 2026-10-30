'use strict';

// ============================================================================
// Public status pages
// ----------------------------------------------------------------------------
// The public endpoint is a window an outsider can look through, so the tests
// pin what it shows AND what it must never show: no incident details, no
// screenshot fields, no workspace internals, 404 for unpublished slugs, and a
// short cache on the response. The CRUD side is owner/admin and workspace-
// scoped like every mutation.
// ============================================================================

const request = require('supertest');

const page = { current: null };
const domainRows = { current: [] };
const incidentRows = { current: [] };
const downtimeRows = { current: [] };
const mockUpdatePatches = [];

const mockSubscriberUpserts = [];

jest.mock('../../src/config/supabase', () => ({
    supabaseAdmin: {
        from: jest.fn((table) => {
            const state = { publishedOnly: false };
            const chain = {
                select: jest.fn(() => chain),
                eq: jest.fn((col, val) => {
                    if (table === 'status_pages' && col === 'published') {
                        state.publishedOnly = val === true;
                    }
                    return chain;
                }),
                in: jest.fn(() => chain),
                gte: jest.fn(() => chain),
                order: jest.fn(() => chain),
                limit: jest.fn(() => chain),
                single: jest.fn(() => Promise.resolve({
                    data: mockUpdatePatches[mockUpdatePatches.length - 1] || null,
                    error: null,
                })),
                upsert: jest.fn((p) => {
                    if (table === 'status_page_subscribers') mockSubscriberUpserts.push(p);
                    mockUpdatePatches.push(p);
                    return chain;
                }),
                maybeSingle: jest.fn(() => {
                    if (table === 'status_pages') {
                        const visible = page.current && (!state.publishedOnly || page.current.published);
                        return Promise.resolve({ data: visible ? page.current : null, error: null });
                    }
                    if (table === 'status_page_subscribers') {
                        return Promise.resolve({ data: null, error: null });
                    }
                    return Promise.resolve({ data: null, error: null });
                }),
                update: jest.fn((p) => { mockUpdatePatches.push(p); return chain; }),
                then: (resolve) => {
                    if (table === 'domains') resolve({ data: domainRows.current, error: null });
                    else if (table === 'maintenance_windows') resolve({ data: [], error: null });
                    else if (table === 'incident_logs') resolve({ data: incidentRows.current.concat(downtimeRows.current), error: null });
                    else resolve({ data: null, error: null });
                },
            };
            return chain;
        }),
    },
}));

const app = require('../../server');

jest.mock('../../src/middleware/auth', () => ({
    requireAuth: jest.fn((req, res, next) => {
        req.user = { id: 'usr_1', email: 'owner@acme.example' };
        req.userClient = { from: jest.fn() };
        next();
    }),
    requireWorkspace: jest.fn((req, res, next) => {
        req.workspace = { id: 'ws_1', name: 'Acme', locale: 'en', plan_tier: 'professional' };
        req.membership = { role: 'owner' };
        next();
    }),
    requireRole: (...roles) => (req, res, next) => {
        if (!req.membership || !roles.includes(req.membership.role)) {
            return res.status(403).json({ error: 'Forbidden' });
        }
        next();
    },
}));

jest.mock('../../src/middleware/rateLimiter', () => ({
    rateLimiter: () => (req, res, next) => next(),
}));

const PAGE = {
    id: 'sp_1', workspace_id: 'ws_1', slug: 'acme', title: 'Acme Status',
    published: true, domain_ids: [],
};

const DOMAINS = [
    { id: 'd1', url: 'https://a.example/', last_status: 'healthy', last_checked_at: '2026-10-28T10:00:00Z', is_active: true },
    { id: 'd2', url: 'https://b.example/', last_status: 'down', last_checked_at: '2026-10-28T10:00:00Z', is_active: true },
];

beforeEach(() => {
    jest.clearAllMocks();
    mockUpdatePatches.length = 0;
    page.current = PAGE;
    domainRows.current = DOMAINS;
    incidentRows.current = [
        { domain_id: 'd2', type: 'downtime', severity: 'high', status: 'open', created_at: '2026-10-28T09:00:00Z', resolved_at: null },
        { domain_id: 'd2', type: 'defacement', severity: 'critical', status: 'resolved', created_at: '2026-10-20T09:00:00Z', resolved_at: '2026-10-20T15:00:00Z', details: { secret: 'x' }, screenshot_path: 'ws/d2/i.png' },
    ];
    downtimeRows.current = [];
});

describe('GET /api/public/status/:slug', () => {
    it('serves a published page: statuses, uptime averages, public-safe incidents', async () => {
        const res = await request(app).get('/api/public/status/acme');

        expect(res.status).toBe(200);
        expect(res.body.page).toEqual({ slug: 'acme', title: 'Acme Status' });
        expect(res.body.summary.overall).toBe('degraded');
        expect(res.body.summary.openIncidents).toBe(1);

        expect(res.body.domains).toHaveLength(2);
        expect(res.body.domains[0]).toMatchObject({ url: 'https://a.example/', status: 'healthy', uptime30d: 100 });
        expect(res.body.domains[0].uptimeByDay).toHaveLength(30);
        expect(res.body.domains[0].integrity).toEqual({ score: expect.any(Number), version: 1 });

        expect(res.body.incidents).toHaveLength(2);
        expect(res.body.incidents[0]).toMatchObject({ type: 'downtime', severity: 'high', status: 'open' });
    });

    it('never leaks internal fields on the public response', async () => {
        const res = await request(app).get('/api/public/status/acme');
        const body = JSON.stringify(res.body);

        // No details, no screenshots, no workspace id, no raw id beyond domain id.
        expect(body).not.toContain('secret');
        expect(body).not.toContain('screenshot');
        expect(body).not.toContain('ws_1');
        expect(body).not.toContain('details');
        expect(res.body.incidents.every(i => !('screenshot_path' in i))).toBe(true);
    });

    it('404s an unpublished page and a malformed slug', async () => {
        page.current = { ...PAGE, published: false };
        expect((await request(app).get('/api/public/status/acme')).status).toBe(404);

        expect((await request(app).get('/api/public/status/UPPER')).status).toBe(404);
        expect((await request(app).get('/api/public/status/x')).status).toBe(404);
    });

    it('sets a short public cache on the response', async () => {
        const res = await request(app).get('/api/public/status/acme');
        expect(res.headers['cache-control']).toBe('public, max-age=30');
    });
});

describe('status-page CRUD', () => {
    it('saves the page with an upsert (one page per workspace)', async () => {
        const res = await request(app).put('/api/status-page')
            .send({ slug: 'acme', title: 'Acme Status', published: true, domain_ids: ['d1000000-0000-4000-8000-000000000001'] });

        expect(res.status).toBe(200);
        expect(mockUpdatePatches[0]).toEqual(expect.objectContaining({
            workspace_id: 'ws_1',
            slug: 'acme',
            published: true,
            domain_ids: ['d1000000-0000-4000-8000-000000000001'],
        }));
    });

    it('rejects a malformed slug', async () => {
        const res = await request(app).put('/api/status-page')
            .send({ slug: 'Not A Slug!' });

        expect(res.status).toBe(400);
        expect(res.body.error).toBe('InvalidSlug');
    });

    it('rejects non-uuid domain selections', async () => {
        const res = await request(app).put('/api/status-page')
            .send({ domain_ids: ['not-a-uuid'] });

        expect(res.status).toBe(400);
        expect(res.body.error).toBe('InvalidDomainIds');
    });
});

describe('POST /api/public/status/:slug/subscribe', () => {
    beforeEach(() => {
        page.current = PAGE;
    });

    it('stores a subscriber for a published page', async () => {
        const res = await request(app)
            .post('/api/public/status/acme/subscribe')
            .send({ email: 'client@corp.example' });

        expect(res.status).toBe(200);
        expect(res.body.success).toBe(true);
        expect(mockSubscriberUpserts).toEqual([
            expect.objectContaining({ email: 'client@corp.example' }),
        ]);
    });

    it('is idempotent-safe: an invalid email is 400, a missing page 404', async () => {
        page.current = { ...PAGE, published: false };
        const unpublished = await request(app)
            .post('/api/public/status/acme/subscribe')
            .send({ email: 'client@corp.example' });
        expect(unpublished.status).toBe(404);

        page.current = PAGE;
        const badEmail = await request(app)
            .post('/api/public/status/acme/subscribe')
            .send({ email: 'not-an-email' });
        expect(badEmail.status).toBe(400);
        expect(badEmail.body.error).toBe('InvalidEmail');
    });
});
