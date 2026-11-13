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
// Honest subscriber roster: upserts land here, eq-filtered lookups filter it.
const subscriberRows = { current: [] };

jest.mock('../../src/config/supabase', () => ({
    supabaseAdmin: {
        from: jest.fn((table) => {
            const state = { publishedOnly: false, customDomain: undefined, verifiedRequired: false };
            const chain = {
                select: jest.fn(() => chain),
                eq: jest.fn((col, val) => {
                    if (table === 'status_pages' && col === 'published') {
                        state.publishedOnly = val === true;
                    }
                    if (table === 'status_pages' && col === 'custom_domain') {
                        state.customDomain = val;
                    }
                    if (table === 'status_page_subscribers') {
                        if (col === 'status_page_id') state.spId = val;
                        if (col === 'unsubscribe_token') state.spTokenHash = val;
                        if (col === 'confirm_token_hash') state.spConfirmHash = val;
                        if (col === 'id') state.spSubscriberId = val;
                    }
                    return chain;
                }),
                not: jest.fn((col, _op, val) => {
                    // The by-host and domain-check routes require
                    // custom_domain_verified_at to be set (IS NOT NULL).
                    if (table === 'status_pages' && col === 'custom_domain_verified_at' && val === null) {
                        state.verifiedRequired = true;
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
                    if (table === 'status_page_subscribers') {
                        mockSubscriberUpserts.push(p);
                        // onConflict (status_page_id,email): replace in place.
                        const i = subscriberRows.current.findIndex(r => r.status_page_id === p.status_page_id && r.email === p.email);
                        if (i >= 0) subscriberRows.current[i] = { ...subscriberRows.current[i], ...p };
                        else {
                        // The schema's id is a UUID (the signed unsubscribe
                        // link validates it as one) — fixtures match.
                        subscriberRows.current.push({
                            id: `00000000-0000-4000-8000-${String(subscriberRows.current.length + 1).padStart(12, '0')}`,
                            ...p,
                        });
                    }
                    }
                    mockUpdatePatches.push(p);
                    return chain;
                }),
                maybeSingle: jest.fn(() => {
                    if (table === 'status_pages') {
                        const p = page.current;
                        let visible = p && (!state.publishedOnly || p.published);
                        if (visible && state.customDomain !== undefined) {
                            // by-host / domain-check lookup: the row must
                            // carry this exact custom domain.
                            visible = p.custom_domain === state.customDomain;
                        }
                        if (visible && state.verifiedRequired) {
                            visible = !!p.custom_domain_verified_at;
                        }
                        return Promise.resolve({ data: visible ? p : null, error: null });
                    }
                    if (table === 'status_page_subscribers') {
                        const rows = subscriberRows.current.filter(r => (
                            (state.spId === undefined || r.status_page_id === state.spId) &&
                            (state.spTokenHash === undefined || r.unsubscribe_token === state.spTokenHash) &&
                            (state.spConfirmHash === undefined || r.confirm_token_hash === state.spConfirmHash)
                        ));
                        return Promise.resolve({ data: rows[0] || null, error: null });
                    }
                    return Promise.resolve({ data: null, error: null });
                }),
                update: jest.fn((p) => {
                    mockUpdatePatches.push(p);
                    if (table === 'status_page_subscribers') {
                        state.pendingUpdate = p;
                    }
                    return chain;
                }),
                then: (resolve) => {
                    if (table === 'status_page_subscribers' && state.pendingUpdate) {
                        const rows = subscriberRows.current.filter(r => (
                            (state.spId === undefined || r.status_page_id === state.spId) &&
                            (state.spTokenHash === undefined || r.unsubscribe_token === state.spTokenHash) &&
                            (state.spSubscriberId === undefined || r.id === state.spSubscriberId)
                        ));
                        rows.forEach(r => Object.assign(r, state.pendingUpdate));
                        resolve({ data: null, error: null });
                        return;
                    }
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

const mockVerifyOwnership = jest.fn();
jest.mock('../../src/lib/domainVerify', () => ({
    verifyDomainOwnership: (...args) => mockVerifyOwnership(...args),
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
    mockVerifyOwnership.mockResolvedValue({ verified: false, method: null });
    mockUpdatePatches.length = 0;
    subscriberRows.current = [];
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

    it('stores an optional WhatsApp number with the subscription', async () => {
        const res = await request(app)
            .post('/api/public/status/acme/subscribe')
            .send({ email: 'client@corp.example', whatsapp_number: '+971 50 123 4567' });

        expect(res.status).toBe(200);
        // Normalised to digits + leading +.
        expect(mockSubscriberUpserts[mockSubscriberUpserts.length - 1]).toEqual(
            expect.objectContaining({ email: 'client@corp.example', whatsapp_number: '+971501234567' })
        );
    });

    it('omits the number when not provided and rejects a malformed one', async () => {
        await request(app)
            .post('/api/public/status/acme/subscribe')
            .send({ email: 'client@corp.example' });
        expect(mockSubscriberUpserts[mockSubscriberUpserts.length - 1].whatsapp_number).toBeNull();

        const bad = await request(app)
            .post('/api/public/status/acme/subscribe')
            .send({ email: 'client@corp.example', whatsapp_number: 'not-a-number' });
        expect(bad.status).toBe(400);
        expect(bad.body.error).toBe('InvalidWhatsappNumber');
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

describe('GET /api/public/status/by-host/:hostname', () => {
    const VERIFIED_PAGE = {
        ...PAGE,
        custom_domain: 'status.client.com',
        custom_domain_verified_at: '2026-11-01T00:00:00Z',
    };

    it('serves a published, verified custom-domain page with the same payload shape as by-slug', async () => {
        page.current = VERIFIED_PAGE;
        const res = await request(app).get('/api/public/status/by-host/status.client.com');

        expect(res.status).toBe(200);
        // Shape parity with the by-slug route: both render the same component.
        expect(res.body.page).toEqual({ slug: 'acme', title: 'Acme Status' });
        expect(res.body.summary).toEqual({ overall: 'degraded', openIncidents: 1 });
        expect(res.body.domains[0]).toMatchObject({ url: 'https://a.example/', status: 'healthy', uptime30d: 100 });
        expect(res.body.domains[0].uptimeByDay).toHaveLength(30);
        expect(res.body.domains[0].integrity).toEqual({ score: expect.any(Number), version: 1 });
        expect(Array.isArray(res.body.maintenance)).toBe(true);
        expect(res.headers['cache-control']).toBe('public, max-age=30');
    });

    it('404s an unverified domain, a wrong hostname, and a malformed hostname', async () => {
        page.current = { ...VERIFIED_PAGE, custom_domain_verified_at: null };
        expect((await request(app).get('/api/public/status/by-host/status.client.com')).status).toBe(404);

        page.current = VERIFIED_PAGE;
        // A different hostname than the page's custom domain.
        expect((await request(app).get('/api/public/status/by-host/other.example')).status).toBe(404);
        // Not a hostname at all.
        expect((await request(app).get('/api/public/status/by-host/UPPER')).status).toBe(404);
        expect((await request(app).get('/api/public/status/by-host/-leading.example')).status).toBe(404);
    });

    it('never leaks internal fields on the by-host response', async () => {
        page.current = VERIFIED_PAGE;
        const res = await request(app).get('/api/public/status/by-host/status.client.com');
        const body = JSON.stringify(res.body);
        expect(body).not.toContain('secret');
        expect(body).not.toContain('screenshot');
        expect(body).not.toContain('ws_1');
        expect(body).not.toContain('custom_domain_token');
    });
});

describe('GET /api/public/domain-check (Caddy on-demand TLS ask endpoint)', () => {
    it('allows a published, verified custom-domain hostname', async () => {
        page.current = {
            ...PAGE,
            custom_domain: 'status.client.com',
            custom_domain_verified_at: '2026-11-01T00:00:00Z',
        };
        const res = await request(app).get('/api/public/domain-check?domain=status.client.com');
        expect(res.status).toBe(200);
        expect(res.body).toEqual({ ok: true });
    });

    it('denies an unverified domain, an unknown domain, and a malformed domain', async () => {
        page.current = { ...PAGE, custom_domain: 'status.client.com', custom_domain_verified_at: null };
        expect((await request(app).get('/api/public/domain-check?domain=status.client.com')).status).toBe(403);

        page.current = { ...PAGE, custom_domain: 'status.client.com', custom_domain_verified_at: '2026-11-01T00:00:00Z' };
        expect((await request(app).get('/api/public/domain-check?domain=unknown.example')).status).toBe(403);
        // No domain parameter at all.
        expect((await request(app).get('/api/public/domain-check')).status).toBe(403);
    });
});

describe('PUT /api/status-page custom domain', () => {
    it('sets a custom domain: validates the shape, generates a token, resets verification, returns the token', async () => {
        const res = await request(app).put('/api/status-page')
            .send({ slug: 'acme', custom_domain: 'Status.Client.com.' });

        expect(res.status).toBe(200);
        expect(mockUpdatePatches[0]).toEqual(expect.objectContaining({
            custom_domain: 'status.client.com',
            custom_domain_verified_at: null,
            custom_domain_token: expect.any(String),
        }));
        expect(mockUpdatePatches[0].custom_domain_token).toMatch(/^[a-f0-9]{32}$/);
        // The one-time token surfaces in the response so the editor can show
        // the TXT instructions.
        expect(res.body.customDomainToken).toBe(mockUpdatePatches[0].custom_domain_token);
    });

    it('rejects an invalid hostname', async () => {
        const res = await request(app).put('/api/status-page')
            .send({ custom_domain: 'not a domain!' });

        expect(res.status).toBe(400);
        expect(res.body.error).toBe('InvalidCustomDomain');
    });

    it('clearing the custom domain nulls the token and verification', async () => {
        // The page previously had a custom domain — clearing it must wipe the
        // token and verification state too.
        page.current = { ...PAGE, custom_domain: 'status.client.com', custom_domain_verified_at: '2026-11-01T00:00:00Z' };
        const res = await request(app).put('/api/status-page')
            .send({ custom_domain: null });

        expect(res.status).toBe(200);
        expect(mockUpdatePatches[0]).toEqual(expect.objectContaining({
            custom_domain: null,
            custom_domain_verified_at: null,
            custom_domain_token: null,
        }));
        expect(res.body.customDomainToken).toBeUndefined();
    });

    it('re-saving with an unchanged domain keeps verification and does not rotate the token', async () => {
        // The editor sends custom_domain on every save; an unrelated edit
        // (title) must not silently de-verify a verified domain.
        page.current = {
            ...PAGE,
            custom_domain: 'status.client.com',
            custom_domain_verified_at: '2026-11-01T00:00:00Z',
            custom_domain_token: 'existing-token',
        };
        const res = await request(app).put('/api/status-page')
            .send({ slug: 'acme', title: 'New Title', custom_domain: 'status.client.com' });

        expect(res.status).toBe(200);
        expect(mockUpdatePatches[0]).not.toHaveProperty('custom_domain');
        expect(mockUpdatePatches[0]).not.toHaveProperty('custom_domain_token');
        expect(mockUpdatePatches[0]).not.toHaveProperty('custom_domain_verified_at');
        expect(res.body.customDomainToken).toBeUndefined();
    });

    it('re-saving with a changed domain resets verification and rotates the token', async () => {
        page.current = {
            ...PAGE,
            custom_domain: 'status.client.com',
            custom_domain_verified_at: '2026-11-01T00:00:00Z',
            custom_domain_token: 'existing-token',
        };
        const res = await request(app).put('/api/status-page')
            .send({ custom_domain: 'status.other.com' });

        expect(res.status).toBe(200);
        expect(mockUpdatePatches[0]).toEqual(expect.objectContaining({
            custom_domain: 'status.other.com',
            custom_domain_verified_at: null,
        }));
        expect(mockUpdatePatches[0].custom_domain_token).not.toBe('existing-token');
        expect(res.body.customDomainToken).toBe(mockUpdatePatches[0].custom_domain_token);
    });
});

describe('POST /api/status-page/custom-domain/verify', () => {
    it('400s when no custom domain is set', async () => {
        const res = await request(app).post('/api/status-page/custom-domain/verify');
        expect(res.status).toBe(400);
        expect(res.body.error).toBe('NoCustomDomain');
        expect(mockVerifyOwnership).not.toHaveBeenCalled();
    });

    it('verifies via DNS proof and stamps verified_at', async () => {
        page.current = {
            ...PAGE,
            custom_domain: 'status.client.com',
            custom_domain_token: 'tok123',
        };
        mockVerifyOwnership.mockResolvedValue({ verified: true, method: 'cname' });

        const res = await request(app).post('/api/status-page/custom-domain/verify');

        expect(res.status).toBe(200);
        expect(res.body).toMatchObject({ verified: true, method: 'cname' });
        expect(mockVerifyOwnership).toHaveBeenCalledWith(expect.objectContaining({
            domain: 'status.client.com',
            token: 'tok123',
        }));
        expect(mockUpdatePatches[mockUpdatePatches.length - 1].custom_domain_verified_at).toBeTruthy();
    });

    it('400s when DNS proof is absent', async () => {
        page.current = {
            ...PAGE,
            custom_domain: 'status.client.com',
            custom_domain_token: 'tok123',
        };
        mockVerifyOwnership.mockResolvedValue({ verified: false, method: null });

        const res = await request(app).post('/api/status-page/custom-domain/verify');

        expect(res.status).toBe(400);
        expect(res.body.error).toBe('NotVerified');
        // No verified_at stamped on failure.
        expect(mockUpdatePatches.some(p => p.custom_domain_verified_at)).toBe(false);
    });
});

describe('double opt-in — end to end', () => {
    const HASH = (v) => require('crypto').createHash('sha256').update(v, 'utf8').digest('hex');
    let envBackup;
    beforeAll(() => {
        envBackup = process.env.SUPABASE_SERVICE_ROLE_KEY;
        process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-signing-key';
    });
    afterAll(() => {
        process.env.SUPABASE_SERVICE_ROLE_KEY = envBackup;
    });

    it('subscribe persists BOTH token hashes; the emailed confirm token completes opt-in', async () => {
        const res = await request(app)
            .post('/api/public/status/acme/subscribe')
            .send({ email: 'client@corp.example' });

        expect(res.status).toBe(200);
        const row = subscriberRows.current[0];
        expect(row.confirm_token_hash).toMatch(/^[a-f0-9]{64}$/);
        expect(row.unsubscribe_token).toMatch(/^[a-f0-9]{64}$/);
        expect(row.confirm_token_hash).not.toBe(row.unsubscribe_token);
        expect(row.confirmed_at).toBeNull();

        // The emailed link carries the RAW confirm token — hash it, match it.
        const rawConfirm = 'a'.repeat(48);
        subscriberRows.current[0].confirm_token_hash = HASH(rawConfirm);
        const confirm = await request(app)
            .get(`/api/status/acme/confirm?token=${rawConfirm}`);
        expect(confirm.status).toBe(200);

        const confirmed = subscriberRows.current[0];
        expect(confirmed.confirmed_at).toBeTruthy();
        // One-time: the confirm credential is cleared after use.
        expect(confirmed.confirm_token_hash).toBeNull();
    });

    it('a replayed confirm token and a wrong token both 404', async () => {
        const rawConfirm = 'b'.repeat(48);
        await request(app).post('/api/public/status/acme/subscribe').send({ email: 'client@corp.example' });
        subscriberRows.current[0].confirm_token_hash = HASH(rawConfirm);

        const first = await request(app).get(`/api/status/acme/confirm?token=${rawConfirm}`);
        expect(first.status).toBe(200);

        // Hash was cleared — the replay misses.
        const replay = await request(app).get(`/api/status/acme/confirm?token=${rawConfirm}`);
        expect(replay.status).toBe(404);

        // A mismatched token never confirms.
        subscriberRows.current[0].confirm_token_hash = HASH('c'.repeat(48));
        const wrong = await request(app).get(`/api/status/acme/confirm?token=${'d'.repeat(48)}`);
        expect(wrong.status).toBe(404);
    });

    it('unsubscribe works via the signed footer link AND the legacy token', async () => {
        await request(app).post('/api/public/status/acme/subscribe').send({ email: 'client@corp.example' });
        const row = subscriberRows.current[0];
        expect(row.unsubscribed_at).toBeUndefined();

        // The stateless signed link (what the email footer carries).
        const { signUnsubscribe } = require('../../src/lib/subscribeLinks');
        const sig = signUnsubscribe(row.id);
        const signed = await request(app)
            .get(`/api/status/acme/unsubscribe?sid=${row.id}&sig=${sig}`);
        expect(signed.status).toBe(200);
        expect(subscriberRows.current[0].unsubscribed_at).toBeTruthy();

        // A tampered signature never unsubscribes.
        const tampered = await request(app)
            .get(`/api/status/acme/unsubscribe?sid=${row.id}&sig=${'0'.repeat(64)}`);
        expect(tampered.status).toBe(404);

        // The legacy emailed-token form still works (re-subscribing upserts
        // the same row and clears the unsubscribe mark).
        const rawUnsub = 'f'.repeat(48);
        await request(app).post('/api/public/status/acme/subscribe').send({ email: 'client@corp.example' });
        subscriberRows.current[0].unsubscribe_token = HASH(rawUnsub);
        const legacy = await request(app)
            .get(`/api/status/acme/unsubscribe?token=${rawUnsub}`);
        expect(legacy.status).toBe(200);
        expect(subscriberRows.current[0].unsubscribed_at).toBeTruthy();
    });
});
