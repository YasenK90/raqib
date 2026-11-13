const request = require('supertest');
const app = require('../../server');
jest.mock('../../src/config/redis', () => ({
    incr: jest.fn().mockResolvedValue(1),
    expire: jest.fn().mockResolvedValue(1),
    del: jest.fn().mockResolvedValue(1),
}));

const { supabaseAdmin, supabaseAuth } = require('../../src/config/supabase');

// Two clients, two roles: routes sign in through `supabaseAuth` (anon key) and
// read workspaces through `supabaseAdmin` (service role). Mocking only the
// admin client left supabaseAuth undefined, so every login threw and returned
// 500 instead of the 401/200 these tests assert.
jest.mock('../../src/config/supabase', () => ({
    supabaseAdmin: {
        auth: {
            admin: {
                createUser: jest.fn(),
                deleteUser: jest.fn()
            },
            refreshSession: jest.fn()
        },
        from: jest.fn()
    },
    supabaseAuth: {
        auth: {
            signInWithPassword: jest.fn()
        }
    },
    createUserClient: jest.fn(() => ({
        auth: {
            getUser: jest.fn().mockResolvedValue({
                data: { user: { id: 'usr_1', email: 'owner@acme.example', email_confirmed_at: '2026-10-01T00:00:00Z' } },
                error: null
            }),
        },
    }))
}));

// Mock rate limiter so we don't get blocked during tests
jest.mock('../../src/middleware/rateLimiter', () => ({
    rateLimiter: () => (req, res, next) => next()
}));

// Workspaces are provisioned by the handle_new_user DB trigger and read back
// through memberships, so both routes end at .single() on a membership row that
// embeds its workspace. This builds that chain for either call shape:
// signup uses .select().eq().eq().single(), login uses .select().eq().limit().single().
function mockProfilesQuery() {
    const chain = {};
    chain.select = jest.fn(() => chain);
    chain.eq = jest.fn(() => chain);
    chain.single = jest.fn().mockResolvedValue({ data: { locale: 'en' }, error: null });
    return chain;
}

function mockMembershipQuery(workspace) {
    const single = jest.fn().mockResolvedValue({
        data: { workspace_id: workspace.id, role: 'owner', workspace },
        error: null
    });
    const chain = {};
    chain.select = jest.fn(() => chain);
    chain.eq = jest.fn(() => chain);
    chain.limit = jest.fn(() => chain);
    chain.single = single;
    return chain;
}

const TEST_WORKSPACE = {
    id: 'ws_1',
    name: 'Test Workspace',
    plan_tier: 'starter',
    subscription_status: 'trialing',
    max_domains: 10
};

describe('Auth API Integration', () => {
    beforeEach(() => {
        jest.clearAllMocks();
    });

    describe('POST /api/auth/signup', () => {
        it('returns 400 if fields are missing', async () => {
            const res = await request(app).post('/api/auth/signup').send({});
            expect(res.status).toBe(400);
            expect(res.body.error).toBe('Bad Request');
        });

        it('creates user and workspace successfully', async () => {
            supabaseAdmin.auth.admin.createUser.mockResolvedValue({
                data: { user: { id: 'usr_1', email: 'test@example.com' } },
                error: null
            });
            supabaseAdmin.from.mockReturnValue(mockMembershipQuery(TEST_WORKSPACE));
            supabaseAuth.auth.signInWithPassword.mockResolvedValue({
                data: { session: { access_token: 'acc_token', refresh_token: 'ref_token' } },
                error: null
            });

            const res = await request(app)
                .post('/api/auth/signup')
                .send({ email: 'test@example.com', password: 'password123', workspace_name: 'Test Workspace' });

            expect(res.status).toBe(201);
            expect(res.body.success).toBe(true);
            expect(res.body.user.id).toBe('usr_1');
            expect(res.body.workspace.name).toBe('Test Workspace');
        });

        it('returns 400 when the password is under 8 characters', async () => {
            const res = await request(app)
                .post('/api/auth/signup')
                .send({ email: 'test@example.com', password: 'short', workspace_name: 'Test Workspace' });

            expect(res.status).toBe(400);
            expect(supabaseAdmin.auth.admin.createUser).not.toHaveBeenCalled();
        });
    });

    describe('POST /api/auth/login', () => {
        it('returns 401 on invalid credentials', async () => {
            supabaseAuth.auth.signInWithPassword.mockResolvedValue({
                data: null,
                error: new Error('Invalid login credentials')
            });

            const res = await request(app)
                .post('/api/auth/login')
                .send({ email: 'test@example.com', password: 'wrongpassword' });

            expect(res.status).toBe(401);
            expect(res.body.error).toBe('Unauthorized');
        });

        it('logs in and returns user and workspace', async () => {
            supabaseAuth.auth.signInWithPassword.mockResolvedValue({
                data: {
                    user: { id: 'usr_1', email: 'test@example.com' },
                    session: { access_token: 'acc_token', refresh_token: 'ref_token' }
                },
                error: null
            });
            supabaseAdmin.from.mockReturnValue(mockMembershipQuery(TEST_WORKSPACE));

            const res = await request(app)
                .post('/api/auth/login')
                .send({ email: 'test@example.com', password: 'password123' });

            expect(res.status).toBe(200);
            expect(res.body.success).toBe(true);
            expect(res.body.user.id).toBe('usr_1');
            expect(res.body.workspace.name).toBe('Test Workspace');
            expect(res.body.access_token).toBe('acc_token');
        });
    });

    describe('POST /api/auth/logout', () => {
        it('revokes the caller\u2019s session server-side', async () => {
            const signOut = jest.fn().mockResolvedValue({ error: null });
            supabaseAdmin.auth.admin.signOut = signOut;

            const res = await request(app)
                .post('/api/auth/logout')
                .set('Authorization', 'Bearer acc_token');

            expect(res.status).toBe(200);
            expect(res.body.success).toBe(true);
            expect(signOut).toHaveBeenCalledWith('acc_token');
        });

        it('401s without a token', async () => {
            const res = await request(app).post('/api/auth/logout');
            expect(res.status).toBe(401);
        });
    });
});
