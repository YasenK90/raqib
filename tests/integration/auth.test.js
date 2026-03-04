const request = require('supertest');
const app = require('../../server');
const { supabaseAdmin } = require('../../src/config/supabase');

// Mock supabase admin client
jest.mock('../../src/config/supabase', () => ({
    supabaseAdmin: {
        auth: {
            admin: {
                createUser: jest.fn(),
                deleteUser: jest.fn()
            },
            signInWithPassword: jest.fn(),
            refreshSession: jest.fn()
        },
        from: jest.fn()
    },
    createUserClient: jest.fn()
}));

// Mock rate limiter so we don't get blocked during tests
jest.mock('../../src/middleware/rateLimiter', () => ({
    rateLimiter: () => (req, res, next) => next()
}));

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

        it('creates user and agency successfully', async () => {
            // Mock auth creation
            supabaseAdmin.auth.admin.createUser.mockResolvedValue({
                data: { user: { id: 'usr_1', email: 'test@example.com' } },
                error: null
            });

            // Mock agency insertion
            const mockInsert = jest.fn().mockReturnValue({
                select: jest.fn().mockReturnValue({
                    single: jest.fn().mockResolvedValue({
                        data: { id: 'ag_1', name: 'Test Agency', plan_tier: 'starter', subscription_status: 'trialing', max_domains: 10 },
                        error: null
                    })
                })
            });
            supabaseAdmin.from.mockReturnValue({ insert: mockInsert });

            // Mock sign in
            supabaseAdmin.auth.signInWithPassword.mockResolvedValue({
                data: { session: { access_token: 'acc_token', refresh_token: 'ref_token' } },
                error: null
            });

            const res = await request(app)
                .post('/api/auth/signup')
                .send({ email: 'test@example.com', password: 'password123', agency_name: 'Test Agency' });

            expect(res.status).toBe(201);
            expect(res.body.success).toBe(true);
            expect(res.body.user.id).toBe('usr_1');
            expect(res.body.agency.name).toBe('Test Agency');

            // Verify session cookie was set
            expect(res.headers['set-cookie']).toBeDefined();
        });
    });

    describe('POST /api/auth/login', () => {
        it('returns 401 on invalid credentials', async () => {
            supabaseAdmin.auth.signInWithPassword.mockResolvedValue({
                data: null,
                error: new Error('Invalid login credentials')
            });

            const res = await request(app)
                .post('/api/auth/login')
                .send({ email: 'test@example.com', password: 'wrongpassword' });

            expect(res.status).toBe(401);
            expect(res.body.error).toBe('Unauthorized');
        });

        it('logs in and returns user and agency', async () => {
            supabaseAdmin.auth.signInWithPassword.mockResolvedValue({
                data: {
                    user: { id: 'usr_1', email: 'test@example.com' },
                    session: { access_token: 'acc_token', refresh_token: 'ref_token' }
                },
                error: null
            });

            const mockSelect = jest.fn().mockReturnValue({
                eq: jest.fn().mockReturnValue({
                    single: jest.fn().mockResolvedValue({
                        data: { id: 'ag_1', name: 'Test Agency' },
                        error: null
                    })
                })
            });
            supabaseAdmin.from.mockReturnValue({ select: mockSelect });

            const res = await request(app)
                .post('/api/auth/login')
                .send({ email: 'test@example.com', password: 'password123' });

            expect(res.status).toBe(200);
            expect(res.body.success).toBe(true);
            expect(res.body.user.id).toBe('usr_1');
            expect(res.body.agency.name).toBe('Test Agency');
            expect(res.headers['set-cookie']).toBeDefined();
        });
    });

    describe('POST /api/auth/logout', () => {
        it('clears the session cookie', async () => {
            const res = await request(app).post('/api/auth/logout');
            expect(res.status).toBe(200);
            expect(res.body.success).toBe(true);
        });
    });
});
