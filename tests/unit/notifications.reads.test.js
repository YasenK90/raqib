'use strict';

// ============================================================================
// Per-item notification reads (migration 34)
// ----------------------------------------------------------------------------
// The watermark marks everything read when the bell opens; per-item reads let
// one click mark ONE incident. Pinned: the single-read path scopes to the
// workspace (another workspace's incident 404s), upserts one row, and the
// mark-all path still rides the membership watermark.
// ============================================================================

const mockUpserts = [];

jest.mock('../../src/config/supabase', () => ({
    supabaseAdmin: {
        from: jest.fn((table) => {
            const state = { filters: {}, single: false };
            const chain = {
                select: jest.fn(() => chain),
                eq: jest.fn((col, val) => { state.filters[col] = val; return chain; }),
                update: jest.fn((p) => { state.pendingUpdate = p; return chain; }),
                upsert: jest.fn((row) => { mockUpserts.push({ table, row }); return chain; }),
                maybeSingle: jest.fn(() => {
                    if (table === 'incident_logs') {
                        const rows = FIXTURES.incidents.current.filter(r => (
                            (state.filters.id === undefined || r.id === state.filters.id) &&
                            (state.filters.workspace_id === undefined || r.workspace_id === state.filters.workspace_id)
                        ));
                        return Promise.resolve({ data: rows[0] || null, error: null });
                    }
                    if (table === 'memberships') {
                        return Promise.resolve({
                            data: FIXTURES.memberships.current.find(m => (
                                m.workspace_id === state.filters.workspace_id && m.user_id === state.filters.user_id
                            )) || null,
                            error: null,
                        });
                    }
                    return Promise.resolve({ data: null, error: null });
                }),
                then: (resolve) => {
                    if (table === 'memberships' && state.pendingUpdate) {
                        const m = FIXTURES.memberships.current.find(m2 => (
                            m2.workspace_id === state.filters.workspace_id && m2.user_id === state.filters.user_id
                        ));
                        if (m) Object.assign(m, state.pendingUpdate);
                    }
                    resolve({ data: null, error: null });
                },
            };
            return chain;
        }),
        auth: { admin: { getUserById: jest.fn().mockResolvedValue({ data: { user: { email: 'a@b.test' } }, error: null }) } },
    },
}));

jest.mock('../../src/middleware/auth', () => ({
    requireAuth: (req, res, next) => {
        req.user = { id: 'usr_1' };
        // The RLS-scoped client the GET routes read through.
        req.userClient = {
            from: (table) => {
                const state = { filters: {} };
                const chain = {
                    select: jest.fn(() => chain),
                    eq: jest.fn((col, val) => { state.filters[col] = val; return chain; }),
                    gt: jest.fn(() => chain),
                    order: jest.fn(() => chain),
                    limit: jest.fn(() => {
                        if (table === 'notification_reads') return Promise.resolve({ data: [], error: null });
                        if (table === 'incident_logs') return Promise.resolve({ data: FIXTURES.incidents.current.filter(r => r.workspace_id === 'ws_1'), error: null });
                        return Promise.resolve({ data: [], error: null });
                    }),
                    maybeSingle: jest.fn(() => {
                        if (table === 'incident_logs') {
                            const rows = FIXTURES.incidents.current.filter(r => (
                                (state.filters.id === undefined || r.id === state.filters.id) &&
                                (state.filters.workspace_id === undefined || r.workspace_id === state.filters.workspace_id)
                            ));
                            return Promise.resolve({ data: rows[0] || null, error: null });
                        }
                        return Promise.resolve({ data: null, error: null });
                    }),
                };
                return chain;
            },
        };
        next();
    },
    requireWorkspace: (req, res, next) => { req.workspace = { id: 'ws_1' }; req.membership = { notification_read_at: null }; next(); },
    requireRole: () => (req, res, next) => next(),
}));

jest.mock('../../src/middleware/rateLimiter', () => ({ rateLimiter: () => (req, res, next) => next() }));

const FIXTURES = {
    incidents: { current: [] },
    memberships: { current: [{ workspace_id: 'ws_1', user_id: 'usr_1', notification_read_at: null }] },
};

const app = require('../../server');

describe('PUT /api/notifications/read — per-item vs mark-all', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        mockUpserts.length = 0;
        FIXTURES.incidents.current = [
            { id: '11111111-1111-4111-8111-111111111111', workspace_id: 'ws_1' },
            { id: '22222222-2222-4222-8222-222222222222', workspace_id: 'ws_other' },
        ];
        FIXTURES.memberships.current = [{ workspace_id: 'ws_1', user_id: 'usr_1', notification_read_at: null }];
    });

    const request = require('supertest');

    it('a body with { id } upserts ONE read row (workspace-scoped)', async () => {
        const res = await request(app)
            .put('/api/notifications/read')
            .send({ id: '11111111-1111-4111-8111-111111111111' });

        expect(res.status).toBe(200);
        expect(mockUpserts).toEqual([
            expect.objectContaining({
                table: 'notification_reads',
                row: expect.objectContaining({ user_id: 'usr_1', incident_id: '11111111-1111-4111-8111-111111111111' }),
            }),
        ]);
        // The watermark is untouched on the single path.
        expect(FIXTURES.memberships.current[0].notification_read_at).toBeNull();
    });

    it('another workspace\u2019s incident id is 404, never marked', async () => {
        const res = await request(app)
            .put('/api/notifications/read')
            .send({ id: '22222222-2222-4222-8222-222222222222' });

        expect(res.status).toBe(404);
        expect(mockUpserts).toHaveLength(0);
    });

    it('an empty body marks all via the membership watermark', async () => {
        const res = await request(app)
            .put('/api/notifications/read')
            .send({});

        expect(res.status).toBe(200);
        expect(mockUpserts).toHaveLength(0);
        expect(FIXTURES.memberships.current[0].notification_read_at).toBeTruthy();
    });
});
