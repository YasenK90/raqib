const request = require('supertest');

// The maintenance API is a privileged, schedule-shaped setting: it is the one
// control that can make the product deliberately silent during a critical
// incident. These tests pin the role gate and the shape validation, because a
// window that silently never matches is worse than no window at all.

const mockAdminFrom = jest.fn();
const mockRole = { current: 'owner' };

jest.mock('../../src/config/supabase', () => ({
    supabaseAdmin: { from: (...args) => mockAdminFrom(...args) },
    createUserClient: jest.fn()
}));

jest.mock('../../src/middleware/auth', () => ({
    requireAuth: jest.fn((req, res, next) => {
        req.user = { id: 'usr_1', email: 'ops@acme.example' };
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

const WINDOW_ID = '22222222-2222-4222-8222-222222222222';

function chain(row) {
    const c = {};
    for (const m of ['select', 'eq', 'order', 'insert', 'update', 'delete']) c[m] = jest.fn(() => c);
    c.single = jest.fn(() => Promise.resolve({ data: row, error: null }));
    c.maybeSingle = jest.fn(() => Promise.resolve({ data: row, error: null }));
    c.then = (resolve) => resolve({ data: row ? [row] : [], error: null });
    return c;
}

const post = (body) =>
    request(app).post('/api/maintenance').set('X-Workspace-Id', 'ws_1').send(body);

describe('POST /api/maintenance — validation', () => {
    beforeEach(() => {
        mockAdminFrom.mockReset();
        mockRole.current = 'owner';
    });

    it('denies a member — a window can silence a critical alert', async () => {
        mockRole.current = 'member';

        const res = await post({
            recurrence: 'once',
            starts_at: '2026-08-20T18:00:00Z',
            ends_at: '2026-08-20T22:00:00Z'
        });

        expect(res.status).toBe(403);
        expect(mockAdminFrom).not.toHaveBeenCalled();
    });

    it('rejects a one-off window with no span', async () => {
        const res = await post({ recurrence: 'once' });
        expect(res.status).toBe(400);
    });

    it('rejects a span that ends before it starts', async () => {
        const res = await post({
            recurrence: 'once',
            starts_at: '2026-08-20T22:00:00Z',
            ends_at: '2026-08-20T18:00:00Z'
        });
        expect(res.status).toBe(400);
        expect(res.body.message).toMatch(/after/i);
    });

    it('rejects a recurring window with no times', async () => {
        expect((await post({ recurrence: 'daily' })).status).toBe(400);
    });

    it('rejects a time that is not HH:MM', async () => {
        const res = await post({ recurrence: 'daily', start_time: '2am', end_time: '04:00' });
        expect(res.status).toBe(400);
    });

    it('rejects a zero-length recurring window', async () => {
        // It would look configured in the UI and never match anything.
        const res = await post({ recurrence: 'daily', start_time: '02:00', end_time: '02:00' });
        expect(res.status).toBe(400);
        expect(res.body.message).toMatch(/differ/i);
    });

    it('rejects a weekly window with no weekdays', async () => {
        const res = await post({ recurrence: 'weekly', start_time: '02:00', end_time: '04:00' });
        expect(res.status).toBe(400);
    });

    it('rejects an out-of-range weekday', async () => {
        const res = await post({
            recurrence: 'weekly', start_time: '02:00', end_time: '04:00', days_of_week: [0, 8]
        });
        expect(res.status).toBe(400);
        expect(res.body.message).toMatch(/Monday/);
    });

    it('rejects an unrecognised timezone', async () => {
        const res = await post({
            recurrence: 'daily', start_time: '02:00', end_time: '04:00', timezone: 'Mars/Olympus'
        });
        expect(res.status).toBe(400);
        expect(res.body.message).toMatch(/timezone/i);
    });

    it('rejects an unknown recurrence', async () => {
        expect((await post({ recurrence: 'fortnightly' })).status).toBe(400);
    });

    it('keeps the error field a machine code and the prose in message', async () => {
        const res = await post({ recurrence: 'once' });
        expect(res.body.error).toBe('InvalidWindow');
        expect(res.body.message).toEqual(expect.any(String));
        expect(res.body.error).not.toContain(' ');
    });
});

describe('POST /api/maintenance — creation', () => {
    beforeEach(() => {
        mockAdminFrom.mockReset();
        mockRole.current = 'owner';
    });

    it('creates a weekly window, de-duplicating and sorting the weekdays', async () => {
        const created = chain({ id: WINDOW_ID, recurrence: 'weekly' });
        mockAdminFrom.mockReturnValue(created);

        const res = await post({
            recurrence: 'weekly',
            start_time: '02:00',
            end_time: '04:00',
            days_of_week: [3, 1, 3],
            timezone: 'Asia/Dubai',
            reason: 'Weekly deploy'
        });

        expect(res.status).toBe(201);
        expect(created.insert).toHaveBeenCalledWith(expect.objectContaining({
            workspace_id: 'ws_1',
            created_by: 'usr_1',
            recurrence: 'weekly',
            days_of_week: [1, 3],
            // The one-off shape must be cleared, or the CHECK constraint would
            // accept a row that describes two things at once.
            starts_at: null,
            ends_at: null
        }));
    });

    it('404s a window scoped to a domain in another workspace', async () => {
        mockAdminFrom.mockReturnValue(chain(null));

        const res = await post({
            recurrence: 'once',
            starts_at: '2026-08-20T18:00:00Z',
            ends_at: '2026-08-20T22:00:00Z',
            domain_id: '33333333-3333-4333-8333-333333333333'
        });

        expect(res.status).toBe(404);
    });
});

describe('DELETE /api/maintenance/:id', () => {
    beforeEach(() => {
        mockAdminFrom.mockReset();
        mockRole.current = 'owner';
    });

    it('rejects a malformed id before touching the database', async () => {
        const res = await request(app)
            .delete('/api/maintenance/nope')
            .set('X-Workspace-Id', 'ws_1');

        expect(res.status).toBe(400);
        expect(mockAdminFrom).not.toHaveBeenCalled();
    });

    it('404s a window outside the caller workspace', async () => {
        mockAdminFrom.mockReturnValue(chain(null));

        const res = await request(app)
            .delete(`/api/maintenance/${WINDOW_ID}`)
            .set('X-Workspace-Id', 'ws_1');

        expect(res.status).toBe(404);
    });

    it('denies a member', async () => {
        mockRole.current = 'member';
        const res = await request(app)
            .delete(`/api/maintenance/${WINDOW_ID}`)
            .set('X-Workspace-Id', 'ws_1');
        expect(res.status).toBe(403);
    });
});
