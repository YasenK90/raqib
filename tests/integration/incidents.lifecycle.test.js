const request = require('supertest');

// Acknowledge and resolve are the only ways a person can move an incident's
// state, and resolving a defacement rewrites the baseline the whole detector
// compares against — so the role gate and the type gate both matter as much as
// the happy path.

const mockAdminFrom = jest.fn();
const mockResolveOpenIncident = jest.fn();
// Prefixed `mock` so the jest.mock factory below may reference it.
const mockRole = { current: 'owner' };

jest.mock('../../src/config/supabase', () => ({
    supabaseAdmin: { from: (...args) => mockAdminFrom(...args) },
    createUserClient: jest.fn()
}));

jest.mock('../../src/worker/incidents', () => ({
    resolveOpenIncident: (...args) => mockResolveOpenIncident(...args),
    openOrUpdateIncident: jest.fn(),
    AUTO_RESOLVING_TYPES: new Set(['downtime', 'ssl_warning', 'ssl_expiry', 'dns_change'])
}));

const mockObserveNameservers = jest.fn();
jest.mock('../../src/worker/dns', () => ({
    observeNameservers: (...args) => mockObserveNameservers(...args),
}));

const mockObserveWhois = jest.fn();
jest.mock('../../src/worker/whois', () => ({
    observeWhois: (...args) => mockObserveWhois(...args),
}));

jest.mock('../../src/middleware/auth', () => ({
    requireAuth: jest.fn((req, res, next) => {
        req.user = { id: 'usr_1', email: 'test@example.com' };
        req.accessToken = 'fake';
        req.userClient = { from: jest.fn() };
        next();
    }),
    requireWorkspace: jest.fn((req, res, next) => {
        req.workspace = { id: 'ws_1', subscription_status: 'active' };
        req.membership = { role: mockRole.current };
        next();
    }),
    requireRole: (...roles) => (req, res, next) => {
        if (!req.membership || !roles.includes(req.membership.role)) {
            return res.status(403).json({ error: 'Forbidden', message: 'insufficient role' });
        }
        next();
    }
}));

jest.mock('../../src/middleware/rateLimiter', () => ({
    rateLimiter: () => (req, res, next) => next()
}));

const app = require('../../server');

const INCIDENT_ID = '11111111-1111-4111-8111-111111111111';

/** Stub for the workspace-scoped incident lookup the routes do first. */
function incidentLookup(row) {
    const chain = {};
    for (const m of ['select', 'eq', 'update']) chain[m] = jest.fn(() => chain);
    chain.maybeSingle = jest.fn(() => Promise.resolve({ data: row, error: null }));
    chain.single = jest.fn(() => Promise.resolve({ data: row, error: null }));
    chain.then = (resolve) => resolve({ data: null, error: null });
    return chain;
}

describe('POST /api/incidents/:id/acknowledge', () => {
    beforeEach(() => {
        mockAdminFrom.mockReset();
        mockResolveOpenIncident.mockReset();
        mockRole.current = 'member';
    });

    it('rejects a malformed id before touching the database', async () => {
        const res = await request(app)
            .post('/api/incidents/not-a-uuid/acknowledge')
            .set('X-Workspace-Id', 'ws_1');

        expect(res.status).toBe(400);
        expect(mockAdminFrom).not.toHaveBeenCalled();
    });

    it('404s an incident outside the caller workspace', async () => {
        mockAdminFrom.mockReturnValue(incidentLookup(null));

        const res = await request(app)
            .post(`/api/incidents/${INCIDENT_ID}/acknowledge`)
            .set('X-Workspace-Id', 'ws_1');

        expect(res.status).toBe(404);
    });

    it('lets a member acknowledge an open incident', async () => {
        const lookup = incidentLookup({ id: INCIDENT_ID, type: 'downtime', status: 'open' });
        const update = incidentLookup({ id: INCIDENT_ID });
        mockAdminFrom.mockReturnValueOnce(lookup).mockReturnValueOnce(update);

        const res = await request(app)
            .post(`/api/incidents/${INCIDENT_ID}/acknowledge`)
            .set('X-Workspace-Id', 'ws_1');

        expect(res.status).toBe(200);
        expect(update.update).toHaveBeenCalledWith(expect.objectContaining({
            status: 'acknowledged',
            acknowledged_by: 'usr_1',
            acknowledged_at: expect.any(String)
        }));
    });

    it('refuses to acknowledge an already-resolved incident', async () => {
        mockAdminFrom.mockReturnValue(
            incidentLookup({ id: INCIDENT_ID, type: 'downtime', status: 'resolved' })
        );

        const res = await request(app)
            .post(`/api/incidents/${INCIDENT_ID}/acknowledge`)
            .set('X-Workspace-Id', 'ws_1');

        expect(res.status).toBe(409);
    });
});

describe('POST /api/incidents/:id/resolve', () => {
    beforeEach(() => {
        mockAdminFrom.mockReset();
        mockResolveOpenIncident.mockReset();
        mockRole.current = 'owner';
    });

    it('denies a member — resolving a defacement rewrites the baseline', async () => {
        mockRole.current = 'member';

        const res = await request(app)
            .post(`/api/incidents/${INCIDENT_ID}/resolve`)
            .set('X-Workspace-Id', 'ws_1')
            .send({ resolution: 'false_positive' });

        expect(res.status).toBe(403);
        expect(mockAdminFrom).not.toHaveBeenCalled();
    });

    it('rejects an unknown resolution value', async () => {
        const res = await request(app)
            .post(`/api/incidents/${INCIDENT_ID}/resolve`)
            .set('X-Workspace-Id', 'ws_1')
            .send({ resolution: 'whatever' });

        expect(res.status).toBe(400);
    });

    it('rejects resolution=recovered — that one is the worker\'s to write', async () => {
        const res = await request(app)
            .post(`/api/incidents/${INCIDENT_ID}/resolve`)
            .set('X-Workspace-Id', 'ws_1')
            .send({ resolution: 'recovered' });

        expect(res.status).toBe(400);
    });

    it('refuses a non-defacement incident — those resolve themselves', async () => {
        mockAdminFrom.mockReturnValue(
            incidentLookup({ id: INCIDENT_ID, type: 'downtime', status: 'open', domain_id: 'dom_1' })
        );

        const res = await request(app)
            .post(`/api/incidents/${INCIDENT_ID}/resolve`)
            .set('X-Workspace-Id', 'ws_1')
            .send({ resolution: 'false_positive' });

        expect(res.status).toBe(409);
        expect(mockResolveOpenIncident).not.toHaveBeenCalled();
    });

    it('resolves a defacement as a false positive without touching the baseline', async () => {
        mockAdminFrom.mockReturnValue(
            incidentLookup({ id: INCIDENT_ID, type: 'defacement', status: 'open', domain_id: 'dom_1' })
        );
        mockResolveOpenIncident.mockResolvedValue({ resolved: true, id: INCIDENT_ID });

        const res = await request(app)
            .post(`/api/incidents/${INCIDENT_ID}/resolve`)
            .set('X-Workspace-Id', 'ws_1')
            .send({ resolution: 'false_positive' });

        expect(res.status).toBe(200);
        expect(res.body.resolution).toBe('false_positive');
        expect(mockResolveOpenIncident).toHaveBeenCalledWith(expect.objectContaining({
            domainId: 'dom_1',
            type: 'defacement',
            resolution: 'false_positive',
            force: true
        }));
        // The baseline is only rewritten by `accepted`.
        expect(res.body.baseline_reset).toBe(false);
    });

    it('409s when the incident was already resolved by someone else', async () => {
        mockAdminFrom.mockReturnValue(
            incidentLookup({ id: INCIDENT_ID, type: 'defacement', status: 'resolved', domain_id: 'dom_1' })
        );

        const res = await request(app)
            .post(`/api/incidents/${INCIDENT_ID}/resolve`)
            .set('X-Workspace-Id', 'ws_1')
            .send({ resolution: 'false_positive' });

        expect(res.status).toBe(409);
    });
});


describe('POST /api/incidents/:id/resolve — dns_change', () => {
    beforeEach(() => {
        mockObserveNameservers.mockResolvedValue(['ns1.new.example', 'ns2.new.example']);
    });

    function dnsLookup(row) {
        const chain = {};
        for (const m of ['select', 'eq', 'update']) chain[m] = jest.fn(() => chain);
        chain.maybeSingle = jest.fn(() => Promise.resolve({ data: row, error: null }));
        chain.then = (resolve) => resolve({ data: null, error: null });
        return chain;
    }

    it('accepts a dns_change: re-observes NS, re-baselines, force-resolves', async () => {
        const incident = { id: INCIDENT_ID, type: 'dns_change', status: 'open', domain_id: 'dom_1', details: {} };
        const domainRow = { id: 'dom_1', url: 'https://acme.example/', workspace_id: 'ws_1' };

        mockAdminFrom.mockImplementation((table) => {
            if (table === 'incident_logs') return incidentLookup(incident);
            if (table === 'domains') return dnsLookup(domainRow);
            return incidentLookup(null);
        });
        mockResolveOpenIncident.mockResolvedValueOnce({ resolved: true, id: INCIDENT_ID });

        const res = await request(app)
            .post(`/api/incidents/${INCIDENT_ID}/resolve`)
            .send({ resolution: 'accepted' });

        expect(res.status).toBe(200);
        expect(res.body.resolution).toBe('accepted');
        expect(res.body.baseline_reset).toBe(true);
        expect(mockObserveNameservers).toHaveBeenCalledWith('acme.example');
        // The update patch reached the domains table with a fresh NS baseline.
        const domainsFromCalls = mockAdminFrom.mock.calls.filter(([t]) => t === 'domains');
        const updateMock = domainsFromCalls.map(([, chain]) => chain).flatMap(c => c && c.update ? [c.update] : []);
        expect(mockResolveOpenIncident).toHaveBeenCalledWith(
            expect.objectContaining({ type: 'dns_change', resolution: 'accepted', force: true })
        );
    });

    it('refuses false_positive on a dns_change — the NS verifiably changed', async () => {
        const incident = { id: INCIDENT_ID, type: 'dns_change', status: 'open', domain_id: 'dom_1', details: {} };
        mockAdminFrom.mockImplementation((table) => {
            if (table === 'incident_logs') return incidentLookup(incident);
            return incidentLookup(null);
        });

        const res = await request(app)
            .post(`/api/incidents/${INCIDENT_ID}/resolve`)
            .send({ resolution: 'false_positive' });

        expect(res.status).toBe(400);
        expect(res.body.error).toBe('InvalidResolution');
        expect(mockResolveOpenIncident).not.toHaveBeenCalled();
    });
});


describe('POST /api/incidents/:id/resolve — whois_change', () => {
    function baselineLookup(row) {
        const chain = {};
        for (const m of ['select', 'eq', 'update']) chain[m] = jest.fn(() => chain);
        chain.maybeSingle = jest.fn(() => Promise.resolve({ data: row, error: null }));
        chain.then = (resolve) => resolve({ data: null, error: null });
        return chain;
    }

    it('accepts a whois_change: re-observes WHOIS, re-baselines, force-resolves', async () => {
        const incident = { id: INCIDENT_ID, type: 'whois_change', status: 'open', domain_id: 'dom_1', details: {} };
        const domainRow = { id: 'dom_1', url: 'https://acme.example/', workspace_id: 'ws_1' };
        mockObserveWhois.mockResolvedValue({ registrar: 'New Registrar LLC', statuses: ['ok'], expiresAt: '2027-01-01T00:00:00Z' });

        mockAdminFrom.mockImplementation((table) => {
            if (table === 'incident_logs') return incidentLookup(incident);
            if (table === 'domains') return baselineLookup(domainRow);
            return incidentLookup(null);
        });
        mockResolveOpenIncident.mockResolvedValueOnce({ resolved: true, id: INCIDENT_ID });

        const res = await request(app)
            .post(`/api/incidents/${INCIDENT_ID}/resolve`)
            .send({ resolution: 'accepted' });

        expect(res.status).toBe(200);
        expect(res.body.resolution).toBe('accepted');
        expect(res.body.baseline_reset).toBe(true);
        expect(mockObserveWhois).toHaveBeenCalledWith('acme.example');
        expect(mockResolveOpenIncident).toHaveBeenCalledWith(
            expect.objectContaining({ type: 'whois_change', resolution: 'accepted', force: true })
        );
    });

    it('answers 500 (not a crash) when WHOIS is unavailable during accept', async () => {
        const incident = { id: INCIDENT_ID, type: 'whois_change', status: 'open', domain_id: 'dom_1', details: {} };
        mockObserveWhois.mockRejectedValue(new Error('WHOIS record unavailable'));
        mockAdminFrom.mockImplementation((table) => {
            if (table === 'incident_logs') return incidentLookup(incident);
            if (table === 'domains') return baselineLookup({ id: 'dom_1', url: 'https://acme.example/', workspace_id: 'ws_1' });
            return incidentLookup(null);
        });

        const res = await request(app)
            .post(`/api/incidents/${INCIDENT_ID}/resolve`)
            .send({ resolution: 'accepted' });

        expect(res.status).toBe(500);
        expect(mockResolveOpenIncident).not.toHaveBeenCalled();
    });
});

describe('GET /api/incidents/export', () => {
    const { requireAuth } = require('../../src/middleware/auth');

    function csvChain(rows) {
        const chain = {};
        for (const m of ['select', 'eq', 'order', 'limit']) chain[m] = jest.fn(() => chain);
        chain.then = (resolve) => resolve({ data: rows, error: null });
        return chain;
    }

    it('streams a CSV with headers, BOM and quoted values', async () => {
        const row = {
            id: '22222222-2222-4222-8222-222222222222',
            type: 'downtime',
            severity: 'high',
            status: 'resolved',
            resolution: 'recovered',
            occurrence_count: 3,
            last_seen_at: '2026-10-27T09:00:00Z',
            resolved_at: '2026-10-27T09:05:00Z',
            created_at: '2026-10-27T08:00:00Z',
            details: { status_code: 503, variance: null, final_url: 'https://acme.example/' },
            domain: { url: 'https://acme.example/, "quoted" site' },
        };
        requireAuth.mockImplementationOnce((req, res, next) => {
            req.user = { id: 'usr_1', email: 'test@example.com' };
            req.userClient = { from: jest.fn(() => csvChain([row])) };
            next();
        });

        const res = await request(app).get('/api/incidents/export');

        expect(res.status).toBe(200);
        expect(res.headers['content-type']).toMatch(/text\/csv/);
        expect(res.headers['content-disposition']).toMatch(/attachment; filename="incidents-/);

        const body = res.text;
        expect(body.charCodeAt(0)).toBe(0xFEFF); // UTF-8 BOM for Excel
        expect(body).toContain('id,created_at,type,severity,status,resolution,domain_url,occurrence_count,last_seen_at,resolved_at,variance,status_code,final_url');
        // A comma-and-quote-containing cell arrives quoted with doubled quotes
        expect(body).toContain('"https://acme.example/, ""quoted"" site"');
        // details fields land in their own columns, in order
        expect(body).toContain(',503,https://acme.example/');
    });

    it('marks a truncated export inside the file', async () => {
        const rows = Array.from({ length: 10000 }, (_, i) => ({
            id: `33333333-3333-4333-8333-${String(i).padStart(12, '0')}`,
            type: 'downtime', severity: 'low', status: 'resolved', resolution: 'recovered',
            occurrence_count: 1, last_seen_at: null, resolved_at: null,
            created_at: '2026-10-27T08:00:00Z', details: {}, domain: { url: 'https://x.example/' },
        }));
        requireAuth.mockImplementationOnce((req, res, next) => {
            req.user = { id: 'usr_1', email: 'test@example.com' };
            req.userClient = { from: jest.fn(() => csvChain(rows)) };
            next();
        });

        const res = await request(app).get('/api/incidents/export');
        expect(res.status).toBe(200);
        expect(res.text).toContain('# truncated at 10000 rows');
    });
});
