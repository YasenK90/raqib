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
    AUTO_RESOLVING_TYPES: new Set(['downtime', 'ssl_warning', 'ssl_expiry'])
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
