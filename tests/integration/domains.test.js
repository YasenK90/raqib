const request = require('supertest');
const app = require('../../server');
const { requireAuth } = require('../../src/middleware/auth');

// Mock auth middleware to bypass real Supabase checks
jest.mock('../../src/middleware/auth', () => ({
    requireAuth: jest.fn((req, res, next) => {
        // Build a fake userClient to spy on
        req.userClient = {
            from: jest.fn()
        };
        req.user = { id: 'usr_1', email: 'test@example.com' };
        req.accessToken = 'fake_token';
        next();
    }),
    // billing.js and domains.js both mount requireWorkspace at import time; the
    // mock must export it or Express throws "requires a callback function".
    requireWorkspace: jest.fn((req, res, next) => {
        req.workspace = {
            id: 'ws_1',
            max_domains: 10,
            plan_tier: 'starter',
            subscription_status: 'active'
        };
        next();
    }),
    requireRole: () => (req, res, next) => next(),
    stampSession: jest.fn(),
    computeFingerprint: jest.fn()
}));

// Mock rate limiter
jest.mock('../../src/middleware/rateLimiter', () => ({
    rateLimiter: () => (req, res, next) => next()
}));

describe('Domains API Integration', () => {
    beforeEach(() => {
        jest.clearAllMocks();
    });

    describe('GET /api/domains', () => {
        it('returns a list of domains', async () => {
            const mockData = [
                { id: 'dom_1', url: 'https://example.com', is_active: true }
            ];

            // Setup req.userClient mock dynamically in the middleware if we could, 
            // but the mock is defined above so we intercept the from() call inside the route.
            // Since we mocked `requireAuth` globally, it runs first and sets req.userClient.
            // We need a way to mock the return value. To do this reliably across tests, 
            // let's adjust requireAuth mock implementation per test:

            requireAuth.mockImplementationOnce((req, res, next) => {
                // The list route paginates: .select(...).order(...).range(...)
                const mockSelect = jest.fn().mockReturnValue({
                    order: jest.fn().mockReturnValue({
                        range: jest.fn().mockResolvedValue({
                            data: mockData,
                            count: mockData.length,
                            error: null
                        })
                    })
                });
                req.userClient = { from: jest.fn().mockReturnValue({ select: mockSelect }) };
                req.user = { id: 'usr_1' };
                next();
            });

            const res = await request(app).get('/api/domains');

            expect(res.status).toBe(200);
            expect(res.body.success).toBe(true);
            expect(res.body.domains.length).toBe(1);
            expect(res.body.domains[0].url).toBe('https://example.com');
        });

        it('handles db errors gracefully', async () => {
            requireAuth.mockImplementationOnce((req, res, next) => {
                const mockSelect = jest.fn().mockReturnValue({
                    order: jest.fn().mockReturnValue({
                        range: jest.fn().mockResolvedValue({
                            data: null,
                            count: null,
                            error: new Error('DB Error')
                        })
                    })
                });
                req.userClient = { from: jest.fn().mockReturnValue({ select: mockSelect }) };
                next();
            });

            const res = await request(app).get('/api/domains');
            expect(res.status).toBe(500);
            expect(res.body.error).toBe('Failed to fetch domains.');
        });
    });

    describe('POST /api/domains', () => {
        it('adds a new domain successfully', async () => {
            requireAuth.mockImplementationOnce((req, res, next) => {
                // Mock agency lookup
                const mockSelectAgency = jest.fn().mockReturnValue({
                    single: jest.fn().mockResolvedValue({
                        data: { id: 'ag_1', max_domains: 10 },
                        error: null
                    })
                });

                // Mock domain count limit check
                const mockSelectCount = jest.fn().mockReturnValue({
                    eq: jest.fn().mockResolvedValue({
                        count: 2,
                        error: null
                    })
                });

                // Mock domain insertion
                const mockInsert = jest.fn().mockReturnValue({
                    select: jest.fn().mockReturnValue({
                        single: jest.fn().mockResolvedValue({
                            data: { id: 'dom_2', url: 'https://newdomain.com', client_id: 'cli_1' },
                            error: null
                        })
                    })
                });

                // Dispatch depending on table
                req.userClient = {
                    from: jest.fn((table) => {
                        if (table === 'agencies') return { select: mockSelectAgency };
                        if (table === 'domains') {
                            return { select: mockSelectCount, insert: mockInsert };
                        }
                    })
                };
                next();
            });

            const res = await request(app)
                .post('/api/domains')
                .send({ client_id: 'cli_1', url: 'https://newdomain.com/' });

            expect(res.status).toBe(201);
            expect(res.body.success).toBe(true);
            expect(res.body.domain.url).toBe('https://newdomain.com');
        });

        it('returns 400 for invalid URL', async () => {
            requireAuth.mockImplementationOnce((req, res, next) => next());

            const res = await request(app)
                .post('/api/domains')
                .send({ client_id: 'cli_1', url: 'not-a-url' });

            expect(res.status).toBe(400);
            expect(res.body.error).toBe('Invalid URL format.');
        });
    });

    describe('DELETE /api/domains/:id', () => {
        it('deletes a domain successfully', async () => {
            requireAuth.mockImplementationOnce((req, res, next) => {
                const mockDelete = jest.fn().mockReturnValue({
                    eq: jest.fn().mockResolvedValue({ error: null })
                });
                req.userClient = { from: jest.fn().mockReturnValue({ delete: mockDelete }) };
                next();
            });

            const res = await request(app).delete('/api/domains/123');
            expect(res.status).toBe(200);
            expect(res.body.success).toBe(true);
            expect(res.body.message).toBe('Domain removed.');
        });
    });
});
