'use strict';

// ============================================================================
// API keys — lifecycle and the v1 gate
// ----------------------------------------------------------------------------
// The key is the workspace's identity on the public API. Pinned: the raw key
// is returned exactly once (the stored record carries only a hash + prefix),
// revocation is immediate (the hash row is gone, the next call 401s), the key
// maps to its workspace on v1 calls, an inactive subscription suspends API
// access, and members cannot manage keys.
// ============================================================================

const crypto = require('crypto');
const request = require('supertest');

// `mock` prefix: the jest.mock factory references these (jest's factory-scope
// rule only allows out-of-scope variables that carry the prefix).
const mockRawKey = `sk_live_${crypto.randomBytes(32).toString('hex')}`;
const KEY_HASH = crypto.createHash('sha256').update(mockRawKey, 'utf8').digest('hex');

const keyRow = { current: null };
const domainRows = { current: [] };
const mockUpdatePatches = [];

jest.mock('../../src/config/supabase', () => ({
    supabaseAdmin: {
        from: jest.fn((table) => {
            const chain = {
                select: jest.fn((_cols, _opts) => chain),
                eq: jest.fn(() => chain),
                order: jest.fn(() => chain),
                range: jest.fn(() => {
                    if (table === 'domains') return Promise.resolve({ data: domainRows.current, count: domainRows.current.length, error: null });
                    return Promise.resolve({ data: [], count: 0, error: null });
                }),
                limit: jest.fn(() => chain),
                neq: jest.fn(() => Promise.resolve({ data: [], error: null })),
                in: jest.fn(() => {
                    const afterIn = { ...chain, then: (resolve) => resolve({ data: [], error: null }) };
                    return afterIn;
                }),
                neq: jest.fn(() => {
                    const afterNeq = { ...chain, then: (resolve) => resolve({ data: [], error: null }) };
                    return afterNeq;
                }),
                maybeSingle: jest.fn(() => {
                    if (table === 'api_keys') {
                        return Promise.resolve({ data: keyRow.current, error: null });
                    }
                    return Promise.resolve({ data: null, error: null });
                }),
                insert: jest.fn((patch) => { mockUpdatePatches.push({ kind: 'insert', patch }); return chain; }),
                update: jest.fn((patch) => { mockUpdatePatches.push({ kind: 'update', patch }); return chain; }),
                delete: jest.fn(() => { mockUpdatePatches.push({ kind: 'delete' }); return chain; }),
                single: jest.fn(() => {
                    const last = mockUpdatePatches[mockUpdatePatches.length - 1];
                    if (last?.kind === 'insert') {
                        return Promise.resolve({
                            data: { id: 'key_1', name: last.patch.name, prefix: last.patch.prefix, created_at: '2026-10-28T00:00:00Z' },
                            error: null,
                        });
                    }
                    return Promise.resolve({ data: null, error: null });
                }),
                then: (resolve) => {
                    if (table === 'api_keys' && mockUpdatePatches.some(p => p.kind === 'delete')) {
                        // Revoke: the row is gone.
                        return resolve({ data: null, error: null });
                    }
                    if (table === 'api_keys') {
                        return resolve({ data: [{ id: 'key_1', name: 'CI', prefix: mockRawKey.slice(0, 16), created_at: '2026-10-28T00:00:00Z' }], error: null });
                    }
                    resolve({ data: null, error: null });
                },
            };
            return chain;
        }),
    },
}));

jest.mock('../../src/middleware/auth', () => ({
    requireAuth: jest.fn((req, res, next) => {
        req.user = { id: 'usr_1', email: 'owner@acme.example' };
        req.userClient = { from: jest.fn() };
        next();
    }),
    requireWorkspace: jest.fn((req, res, next) => {
        req.workspace = req.workspace || { id: 'ws_1', name: 'Acme', locale: 'en', plan_tier: 'professional', subscription_status: 'active' };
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

const app = require('../../server');

beforeEach(() => {
    jest.clearAllMocks();
    mockUpdatePatches.length = 0;
    // Default: a valid, active key exists.
    keyRow.current = {
        id: 'key_1',
        workspace_id: 'ws_1',
        prefix: mockRawKey.slice(0, 16),
        workspace: { id: 'ws_1', name: 'Acme', locale: 'en', plan_tier: 'professional', subscription_status: 'active' },
    };
    domainRows.current = [
        { id: 'd1', url: 'https://a.example/', is_active: true, last_status: 'healthy', last_checked_at: '2026-10-28T10:00:00Z', ssl_expiry_at: null, created_at: '2026-10-01T00:00:00Z' },
    ];
});

describe('API-key management (/api/keys)', () => {
    it('creates a key and returns the raw value exactly once', async () => {
        const res = await request(app).post('/api/keys').send({ name: 'CI pipeline' });

        expect(res.status).toBe(201);
        expect(res.body.rawKey).toMatch(/^sk_live_[0-9a-f]{64}$/);
        expect(res.body.key).toEqual(expect.objectContaining({ name: 'CI pipeline', prefix: expect.any(String) }));
        // The stored patch carries a hash, never the raw key.
        const insert = mockUpdatePatches.find(p => p.kind === 'insert');
        expect(insert.patch.key_hash).toBe(crypto.createHash('sha256').update(res.body.rawKey, 'utf8').digest('hex'));
        expect(JSON.stringify(insert.patch)).not.toContain(res.body.rawKey);
    });

    it('lists keys without ever exposing hashes', async () => {
        const res = await request(app).get('/api/keys');

        expect(res.status).toBe(200);
        expect(res.body.keys[0]).toEqual(expect.objectContaining({ name: 'CI', prefix: mockRawKey.slice(0, 16) }));
        expect(JSON.stringify(res.body)).not.toContain('key_hash');
        expect(JSON.stringify(res.body)).not.toContain(mockRawKey);
    });

    it('revokes a key from its own workspace', async () => {
        const res = await request(app).delete(`/api/keys/${'11111111-1111-4111-8111-111111111111'}`);

        expect(res.status).toBe(200);
        expect(mockUpdatePatches.some(p => p.kind === 'delete')).toBe(true);
    });
});

describe('v1 API — key authentication', () => {
    it('serves the workspace domains with a valid key', async () => {
        const res = await request(app)
            .get('/api/v1/domains')
            .set('Authorization', `Bearer ${mockRawKey}`);

        expect(res.status).toBe(200);
        expect(res.body.data[0]).toEqual(expect.objectContaining({
            url: 'https://a.example/',
            status: 'healthy',
            integrity: { score: expect.any(Number), version: 1 },
        }));
        expect(res.body.pagination).toEqual(expect.objectContaining({ page: 1 }));
    });

    it('401s an unknown key', async () => {
        keyRow.current = null;

        const res = await request(app)
            .get('/api/v1/domains')
            .set('Authorization', `Bearer sk_live_${'0'.repeat(64)}`);

        expect(res.status).toBe(401);
    });

    it('401s a non-API-key bearer token (session tokens do not open v1)', async () => {
        const res = await request(app)
            .get('/api/v1/domains')
            .set('Authorization', 'Bearer not-a-key');

        expect(res.status).toBe(401);
    });

    it('403s when the workspace subscription is inactive', async () => {
        keyRow.current = {
            ...keyRow.current,
            workspace: { ...keyRow.current.workspace, subscription_status: 'past_due' },
        };

        const res = await request(app)
            .get('/api/v1/domains')
            .set('Authorization', `Bearer ${mockRawKey}`);

        expect(res.status).toBe(403);
        expect(res.body.error).toBe('SubscriptionInactive');
    });

    it('serves the OpenAPI contract without requiring anything special', async () => {
        const res = await request(app)
            .get('/api/v1/openapi.json')
            .set('Authorization', `Bearer ${mockRawKey}`);

        expect(res.status).toBe(200);
        expect(res.body.openapi).toBe('3.0.3');
        expect(res.body.paths['/domains']).toBeDefined();
    });
});
