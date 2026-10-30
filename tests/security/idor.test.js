'use strict';

/**
 * IDOR (Insecure Direct Object Reference) Security Tests
 *
 * Validates that workspace isolation is enforced — a user in Workspace A
 * cannot access data belonging to Workspace B by manipulating IDs or headers.
 * Covers threat model items: AC-1 through AC-4, E-1, PE-1
 */

const request = require('supertest');
const app = require('../../server');

// ── Two isolated workspaces with different users ────────────────────────────
const WORKSPACE_A = {
    id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
    name: 'Workspace A',
    plan_tier: 'professional',
    max_domains: 50,
    subscription_status: 'active',
};
const WORKSPACE_B = {
    id: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
    name: 'Workspace B',
    plan_tier: 'starter',
    max_domains: 10,
    subscription_status: 'active',
};

const USER_A = { id: 'user-a-id-0001', email: 'alice@example.com' };
const USER_B = { id: 'user-b-id-0002', email: 'bob@example.com' };

// ── Mock auth + workspace middleware ────────────────────────────────────────
// We mock the full middleware chain so we can simulate two different users
// hitting the same endpoints with different workspace contexts.

jest.mock('../../src/middleware/auth', () => {
    // Store the "current user" context that tests can swap
    let _currentUser = null;
    let _currentWorkspace = null;
    let _currentMembership = null;
    let _userClientFactory = null;

    return {
        // Tests call this to set up the identity for the next request
        __setContext: (user, workspace, membership, userClientFactory) => {
            _currentUser = user;
            _currentWorkspace = workspace;
            _currentMembership = membership;
            _userClientFactory = userClientFactory;
        },
        requireAuth: jest.fn((req, res, next) => {
            if (!_currentUser) {
                return res.status(401).json({ error: 'Unauthorized' });
            }
            req.user = _currentUser;
            req.accessToken = 'fake_token';
            req.userClient = _userClientFactory ? _userClientFactory() : { from: jest.fn() };
            next();
        }),
        requireWorkspace: jest.fn((req, res, next) => {
            const wsHeader = req.headers['x-workspace-id'];

            // Simulate the real middleware: reject if header doesn't match the user's workspace
            if (!wsHeader || wsHeader !== _currentWorkspace?.id) {
                return res.status(403).json({
                    error: 'Forbidden',
                    message: 'You are not a member of this workspace.'
                });
            }
            req.workspace = _currentWorkspace;
            req.membership = _currentMembership;
            next();
        }),
        requireRole: (...roles) => (req, res, next) => {
            if (!req.membership || !roles.includes(req.membership.role)) {
                return res.status(403).json({ error: 'Forbidden' });
            }
            next();
        },
        stampSession: jest.fn(),
        computeFingerprint: jest.fn(),
    };
});

// Mock rate limiter to not interfere with security tests
jest.mock('../../src/middleware/rateLimiter', () => ({
    rateLimiter: () => (_req, _res, next) => next()
}));

// Mock SSRF validator (not under test here)
jest.mock('../../src/worker/ssrf', () => ({
    validateTargetUrl: jest.fn().mockResolvedValue({ hostname: 'example.com', resolvedIPs: ['93.184.216.34'] })
}));

// Mock BullMQ queue
jest.mock('../../src/worker/queue', () => ({
    domainCheckQueue: {
        add: jest.fn().mockResolvedValue({ id: 'job-123' }),
        getJobCountByTypes: jest.fn().mockResolvedValue(0),
    },
    createRedisConnection: jest.fn(),
    QUEUE_NAME: 'domain-checks'
}));

// Mock redis for cooldown checks
jest.mock('../../src/config/redis', () => ({
    set: jest.fn().mockResolvedValue('OK'),
    ttl: jest.fn().mockResolvedValue(60),
    incr: jest.fn().mockResolvedValue(1),
    expire: jest.fn().mockResolvedValue(1),
    eval: jest.fn().mockResolvedValue([1, 99, 0]),
    on: jest.fn(),
    get: jest.fn(),
    ping: jest.fn().mockResolvedValue('PONG'),
    quit: jest.fn(),
}));

const { __setContext } = require('../../src/middleware/auth');

// ── Helper: build a mock userClient that returns data scoped to a workspace ──
function buildUserClient(workspaceId, mockData = {}) {
    const domains = (mockData.domains || []).filter(d => d.workspace_id === workspaceId);
    const incidents = (mockData.incidents || []).filter(i => i.workspace_id === workspaceId);
    const groups = (mockData.groups || []).filter(g => g.workspace_id === workspaceId);

    return () => ({
        from: jest.fn((table) => {
            if (table === 'domains') {
                return {
                    select: jest.fn().mockReturnValue({
                        order: jest.fn().mockReturnValue({
                            range: jest.fn().mockResolvedValue({
                                data: domains,
                                error: null,
                                count: domains.length,
                            })
                        }),
                        // Integrity Score's open-incidents query.
                        in: jest.fn().mockReturnValue({
                            neq: jest.fn().mockResolvedValue({ data: [], error: null }),
                        }),
                        then: (resolve) => resolve({ data: [], error: null }),
                        eq: jest.fn().mockImplementation((_col, id) => ({
                            single: jest.fn().mockResolvedValue({
                                data: domains.find(d => d.id === id) || null,
                                error: domains.find(d => d.id === id) ? null : { code: 'PGRST116' },
                            }),
                            order: jest.fn().mockReturnValue({
                                limit: jest.fn().mockReturnValue({
                                    single: jest.fn().mockResolvedValue({
                                        data: domains.find(d => d.id === id) || null,
                                        error: domains.find(d => d.id === id) ? null : { code: 'PGRST116' },
                                    })
                                })
                            })
                        })),
                    }),
                };
            }
            if (table === 'incident_logs') {
                return {
                    select: jest.fn().mockReturnValue({
                        // Integrity Score's open-incidents query (list route).
                        in: jest.fn().mockReturnValue({
                            neq: jest.fn().mockResolvedValue({ data: [], error: null }),
                        }),
                        eq: jest.fn().mockReturnValue({
                            order: jest.fn().mockReturnValue({
                                range: jest.fn().mockResolvedValue({
                                    data: incidents,
                                    error: null,
                                    count: incidents.length,
                                })
                            })
                        }),
                        gte: jest.fn().mockReturnValue({
                            data: incidents,
                            error: null,
                            count: incidents.length,
                        }),
                        order: jest.fn().mockReturnValue({
                            range: jest.fn().mockResolvedValue({
                                data: incidents,
                                error: null,
                                count: incidents.length,
                            })
                        }),
                    }),
                };
            }
            if (table === 'groups') {
                return {
                    select: jest.fn().mockReturnValue({
                        order: jest.fn().mockResolvedValue({
                            data: groups,
                            error: null,
                        })
                    }),
                };
            }
            return { select: jest.fn().mockReturnValue({ eq: jest.fn() }) };
        })
    });
}

// ── Shared test data ────────────────────────────────────────────────────────
const ALL_DATA = {
    domains: [
        { id: 'dom-a1', url: 'https://a1.example.com', workspace_id: WORKSPACE_A.id, is_active: true, baseline_hash: 'abc', consecutive_failures: 0 },
        { id: 'dom-a2', url: 'https://a2.example.com', workspace_id: WORKSPACE_A.id, is_active: true, baseline_hash: 'def', consecutive_failures: 0 },
        { id: 'dom-b1', url: 'https://b1.example.com', workspace_id: WORKSPACE_B.id, is_active: true, baseline_hash: 'ghi', consecutive_failures: 0 },
    ],
    incidents: [
        { id: 'inc-a1', domain_id: 'dom-a1', workspace_id: WORKSPACE_A.id, type: 'downtime', severity: 'high' },
        { id: 'inc-b1', domain_id: 'dom-b1', workspace_id: WORKSPACE_B.id, type: 'defacement', severity: 'critical' },
    ],
    groups: [
        { id: 'grp-a1', name: 'Group A', workspace_id: WORKSPACE_A.id },
        { id: 'grp-b1', name: 'Group B', workspace_id: WORKSPACE_B.id },
    ],
    profiles: [
        { user_id: 'user-a', locale: 'en' },
        { user_id: 'user-b', locale: 'ar' },
    ],
};

describe('IDOR / Cross-Workspace Isolation', () => {

    afterEach(() => {
        jest.clearAllMocks();
    });

    // ── 1. Workspace header manipulation ────────────────────────────────
    describe('workspace header manipulation', () => {
        it('rejects requests with a workspace ID the user is not a member of', async () => {
            __setContext(
                USER_A,
                WORKSPACE_A,
                { id: 'mem-a', role: 'owner', workspace_id: WORKSPACE_A.id, user_id: USER_A.id },
                buildUserClient(WORKSPACE_A.id, ALL_DATA)
            );

            // User A tries to access Workspace B by changing the header
            const res = await request(app)
                .get('/api/domains')
                .set('Authorization', 'Bearer fake_token')
                .set('X-Workspace-Id', WORKSPACE_B.id);

            expect(res.status).toBe(403);
            expect(res.body.error).toBe('Forbidden');
        });

        it('rejects requests with missing workspace header', async () => {
            __setContext(
                USER_A,
                WORKSPACE_A,
                { id: 'mem-a', role: 'owner', workspace_id: WORKSPACE_A.id, user_id: USER_A.id },
                buildUserClient(WORKSPACE_A.id, ALL_DATA)
            );

            const res = await request(app)
                .get('/api/domains')
                .set('Authorization', 'Bearer fake_token');
            // No X-Workspace-Id header

            expect(res.status).toBe(403);
        });

        it('rejects requests with malformed workspace UUID', async () => {
            __setContext(
                USER_A,
                WORKSPACE_A,
                { id: 'mem-a', role: 'owner', workspace_id: WORKSPACE_A.id, user_id: USER_A.id },
                buildUserClient(WORKSPACE_A.id, ALL_DATA)
            );

            const res = await request(app)
                .get('/api/domains')
                .set('Authorization', 'Bearer fake_token')
                .set('X-Workspace-Id', 'not-a-uuid');

            expect(res.status).toBe(403);
        });
    });

    // ── 2. Domain data isolation ────────────────────────────────────────
    describe('domain data isolation', () => {
        it('User A sees only their own domains', async () => {
            __setContext(
                USER_A,
                WORKSPACE_A,
                { id: 'mem-a', role: 'owner', workspace_id: WORKSPACE_A.id, user_id: USER_A.id },
                buildUserClient(WORKSPACE_A.id, ALL_DATA)
            );

            const res = await request(app)
                .get('/api/domains')
                .set('Authorization', 'Bearer fake_token')
                .set('X-Workspace-Id', WORKSPACE_A.id);

            expect(res.status).toBe(200);
            expect(res.body.domains).toHaveLength(2);
            // Verify none of Workspace B's domains leak through
            const domainIds = res.body.domains.map(d => d.id);
            expect(domainIds).not.toContain('dom-b1');
            expect(domainIds).toContain('dom-a1');
            expect(domainIds).toContain('dom-a2');
        });

        it('User B sees only their own domains', async () => {
            __setContext(
                USER_B,
                WORKSPACE_B,
                { id: 'mem-b', role: 'owner', workspace_id: WORKSPACE_B.id, user_id: USER_B.id },
                buildUserClient(WORKSPACE_B.id, ALL_DATA)
            );

            const res = await request(app)
                .get('/api/domains')
                .set('Authorization', 'Bearer fake_token')
                .set('X-Workspace-Id', WORKSPACE_B.id);

            expect(res.status).toBe(200);
            expect(res.body.domains).toHaveLength(1);
            expect(res.body.domains[0].id).toBe('dom-b1');
        });

        it('User A cannot fetch a domain belonging to Workspace B by ID', async () => {
            __setContext(
                USER_A,
                WORKSPACE_A,
                { id: 'mem-a', role: 'owner', workspace_id: WORKSPACE_A.id, user_id: USER_A.id },
                buildUserClient(WORKSPACE_A.id, ALL_DATA)
            );

            const res = await request(app)
                .get('/api/domains/dom-b1')
                .set('Authorization', 'Bearer fake_token')
                .set('X-Workspace-Id', WORKSPACE_A.id);

            // RLS-scoped client won't find dom-b1 in Workspace A → 404
            expect(res.status).toBe(404);
        });
    });

    // ── 3. Group data isolation ─────────────────────────────────────────
    describe('group data isolation', () => {
        it('User A sees only Workspace A groups', async () => {
            __setContext(
                USER_A,
                WORKSPACE_A,
                { id: 'mem-a', role: 'owner', workspace_id: WORKSPACE_A.id, user_id: USER_A.id },
                buildUserClient(WORKSPACE_A.id, ALL_DATA)
            );

            const res = await request(app)
                .get('/api/groups')
                .set('Authorization', 'Bearer fake_token')
                .set('X-Workspace-Id', WORKSPACE_A.id);

            expect(res.status).toBe(200);
            const groupIds = res.body.groups.map(g => g.id);
            expect(groupIds).toContain('grp-a1');
            expect(groupIds).not.toContain('grp-b1');
        });
    });

    // ── 3b. Profile isolation ───────────────────────────────────────────
    describe('profile isolation', () => {
        // The write path is scoped by .eq('user_id', req.user.id) and takes no
        // id from the request body, so cross-user writes are structurally
        // impossible. These cover what IS reachable: bad input and no auth.
        it('rejects an unsupported locale', async () => {
            __setContext(
                USER_A,
                WORKSPACE_A,
                { id: 'mem-a', role: 'owner', workspace_id: WORKSPACE_A.id, user_id: USER_A.id },
                buildUserClient(WORKSPACE_A.id, ALL_DATA)
            );

            const res = await request(app)
                .patch('/api/auth/profile')
                .set('Authorization', 'Bearer fake_token')
                .send({ locale: 'fr' });

            expect(res.status).toBe(400);
            // Prose moved to `message` when the API was localised; `error` is now
            // a stable code so clients can branch on it in any language.
            expect(res.body.error).toBe('UnsupportedLocale');
            expect(res.body.message).toBe('Unsupported locale.');
        });

        it('rejects a profile update without auth', async () => {
            __setContext(null, null, null, null);

            const res = await request(app)
                .patch('/api/auth/profile')
                .send({ locale: 'ar' });

            expect(res.status).toBe(401);
        });
    });

    // ── 4. Notification data isolation ──────────────────────────────────
    describe('notification data isolation', () => {
        it('User A cannot see Workspace B notifications by swapping header', async () => {
            __setContext(
                USER_A,
                WORKSPACE_A,
                { id: 'mem-a', role: 'owner', workspace_id: WORKSPACE_A.id, user_id: USER_A.id, notification_read_at: null },
                buildUserClient(WORKSPACE_A.id, ALL_DATA)
            );

            // Attempt to access notifications with Workspace B's ID
            const res = await request(app)
                .get('/api/notifications')
                .set('Authorization', 'Bearer fake_token')
                .set('X-Workspace-Id', WORKSPACE_B.id);

            // Middleware rejects (403) or route not mounted on this branch (404)
            expect([403, 404]).toContain(res.status);
        });
    });

    // ── 5. Billing isolation ────────────────────────────────────────────
    describe('billing isolation', () => {
        it('User A cannot view Workspace B billing by swapping header', async () => {
            __setContext(
                USER_A,
                WORKSPACE_A,
                { id: 'mem-a', role: 'owner', workspace_id: WORKSPACE_A.id, user_id: USER_A.id },
                buildUserClient(WORKSPACE_A.id, ALL_DATA)
            );

            const res = await request(app)
                .get('/api/billing/current')
                .set('Authorization', 'Bearer fake_token')
                .set('X-Workspace-Id', WORKSPACE_B.id);

            expect(res.status).toBe(403);
        });

        it('non-owner cannot cancel billing (privilege escalation)', async () => {
            __setContext(
                USER_A,
                WORKSPACE_A,
                { id: 'mem-a', role: 'member', workspace_id: WORKSPACE_A.id, user_id: USER_A.id },
                buildUserClient(WORKSPACE_A.id, ALL_DATA)
            );

            const res = await request(app)
                .post('/api/billing/cancel')
                .set('Authorization', 'Bearer fake_token')
                .set('X-Workspace-Id', WORKSPACE_A.id);

            expect(res.status).toBe(403);
        });

        it('non-owner cannot initiate checkout (privilege escalation)', async () => {
            __setContext(
                USER_A,
                WORKSPACE_A,
                { id: 'mem-a', role: 'member', workspace_id: WORKSPACE_A.id, user_id: USER_A.id },
                buildUserClient(WORKSPACE_A.id, ALL_DATA)
            );

            const res = await request(app)
                .post('/api/billing/checkout')
                .set('Authorization', 'Bearer fake_token')
                .set('X-Workspace-Id', WORKSPACE_A.id)
                .send({ target_tier: 'enterprise' });

            expect(res.status).toBe(403);
        });
    });

    // ── 6. Invite isolation ─────────────────────────────────────────────
    describe('invite isolation', () => {
        it('member cannot create invites (requires owner/admin)', async () => {
            __setContext(
                USER_A,
                WORKSPACE_A,
                { id: 'mem-a', role: 'member', workspace_id: WORKSPACE_A.id, user_id: USER_A.id },
                buildUserClient(WORKSPACE_A.id, ALL_DATA)
            );

            const res = await request(app)
                .post(`/api/workspaces/${WORKSPACE_A.id}/invites`)
                .set('Authorization', 'Bearer fake_token')
                .set('X-Workspace-Id', WORKSPACE_A.id)
                .send({ email: 'new@example.com', role: 'member' });

            expect(res.status).toBe(403);
        });

        it('User A cannot create invites in Workspace B', async () => {
            __setContext(
                USER_A,
                WORKSPACE_A,
                { id: 'mem-a', role: 'owner', workspace_id: WORKSPACE_A.id, user_id: USER_A.id },
                buildUserClient(WORKSPACE_A.id, ALL_DATA)
            );

            const res = await request(app)
                .post(`/api/workspaces/${WORKSPACE_B.id}/invites`)
                .set('Authorization', 'Bearer fake_token')
                .set('X-Workspace-Id', WORKSPACE_B.id)
                .send({ email: 'new@example.com', role: 'member' });

            expect(res.status).toBe(403);
        });
    });

    // ── 7. Unauthenticated access ───────────────────────────────────────
    describe('unauthenticated access', () => {
        it('rejects domain listing without auth token', async () => {
            __setContext(null, null, null, null);

            const res = await request(app)
                .get('/api/domains')
                .set('X-Workspace-Id', WORKSPACE_A.id);

            expect(res.status).toBe(401);
        });

        it('rejects group listing without auth token', async () => {
            __setContext(null, null, null, null);

            const res = await request(app)
                .get('/api/groups')
                .set('X-Workspace-Id', WORKSPACE_A.id);

            expect(res.status).toBe(401);
        });

        it('rejects notification listing without auth token', async () => {
            __setContext(null, null, null, null);

            const res = await request(app)
                .get('/api/notifications')
                .set('X-Workspace-Id', WORKSPACE_A.id);

            // Auth rejects (401) or route not mounted on this branch (404)
            expect([401, 404]).toContain(res.status);
        });
    });
});
