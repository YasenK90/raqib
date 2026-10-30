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
                // and then runs an open-incidents query (.in().neq()) for the
                // Integrity Score — the chain covers both call shapes.
                const listRow = (row) => ({
                    ...row,
                    dns_baseline: null,
                    whois_baseline: null,
                });
                const listData = mockData.map(listRow);
                const resolved = { data: listData, count: listData.length, error: null };
                const mockSelect = jest.fn().mockReturnValue({
                    order: jest.fn().mockReturnValue({
                        range: jest.fn().mockResolvedValue(resolved),
                        in: jest.fn().mockReturnValue({
                            neq: jest.fn().mockResolvedValue({ data: [], error: null }),
                        }),
                        // The second (open-incidents) query is also a select —
                        // a fresh from() gets its own chain via the table check
                        // below; same-table repeats resolve empty.
                        then: (resolve) => resolve({ data: [], error: null }),
                    }),
                    in: jest.fn().mockReturnValue({
                        neq: jest.fn().mockResolvedValue({ data: [], error: null }),
                    }),
                    then: (resolve) => resolve({ data: [], error: null }),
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
            // `error` is a stable machine code; `message` carries the localised
            // prose. Asserting both pins the contract i18n introduced: clients
            // may switch on the code, users read the message.
            expect(res.body.error).toBe('DomainsFetchFailed');
            expect(res.body.message).toBe('Failed to fetch domains.');
        });
    });

    describe('POST /api/domains', () => {
        it('adds a new domain successfully', async () => {
            requireAuth.mockImplementationOnce((req, res, next) => {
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
                            data: { id: 'dom_2', url: 'https://newdomain.com', group_id: 'grp_1' },
                            error: null
                        })
                    })
                });

                req.userClient = {
                    from: jest.fn((table) => {
                        // The create path validates the group belongs to the
                        // workspace through the caller's own client.
                        if (table === 'groups') {
                            return {
                                select: jest.fn().mockReturnValue({
                                    eq: jest.fn().mockReturnValue({
                                        eq: jest.fn().mockReturnValue({
                                            maybeSingle: jest.fn().mockResolvedValue({
                                                data: { id: 'grp_1' },
                                                error: null
                                            })
                                        })
                                    })
                                })
                            };
                        }
                        return { select: mockSelectCount, insert: mockInsert };
                    })
                };
                next();
            });

            const res = await request(app)
                .post('/api/domains')
                .send({ group_id: 'grp_1', url: 'https://newdomain.com/' });

            expect(res.status).toBe(201);
            expect(res.body.success).toBe(true);
            expect(res.body.domain.url).toBe('https://newdomain.com');
        });

        it('returns 400 for invalid URL', async () => {
            requireAuth.mockImplementationOnce((req, res, next) => next());

            const res = await request(app)
                .post('/api/domains')
                .send({ group_id: 'grp_1', url: 'not-a-url' });

            expect(res.status).toBe(400);
            expect(res.body.error).toBe('InvalidUrl');
            expect(res.body.message).toBe('That does not look like a valid URL.');
        });

        it('creates a domain with no group', async () => {
            let insertedRow;

            requireAuth.mockImplementationOnce((req, res, next) => {
                const mockSelectCount = jest.fn().mockReturnValue({
                    eq: jest.fn().mockResolvedValue({ count: 2, error: null })
                });

                const mockInsert = jest.fn((row) => {
                    insertedRow = row;
                    return {
                        select: jest.fn().mockReturnValue({
                            single: jest.fn().mockResolvedValue({
                                data: { id: 'dom_3', url: row.url, group_id: row.group_id },
                                error: null
                            })
                        })
                    };
                });

                req.userClient = {
                    from: jest.fn(() => ({ select: mockSelectCount, insert: mockInsert }))
                };
                next();
            });

            // Use a resolvable host: validateTargetUrl does a real DNS lookup and
            // rejects anything that does not resolve, so a made-up subdomain would
            // 400 on SSRF grounds and tell us nothing about grouping.
            const res = await request(app)
                .post('/api/domains')
                .send({ url: 'https://example.com' });

            expect(res.status).toBe(201);
            expect(res.body.success).toBe(true);
            expect(insertedRow.group_id).toBeNull();
        });

        it('rejects a domain with no url', async () => {
            requireAuth.mockImplementationOnce((req, res, next) => next());

            const res = await request(app)
                .post('/api/domains')
                .send({ group_id: 'grp_1' });

            expect(res.status).toBe(400);
            expect(res.body.error).toBe('UrlRequired');
            expect(res.body.message).toBe('url is required.');
        });
    });

    describe('PATCH /api/domains/:id', () => {
        it('ungroups a domain via group_id: null', async () => {
            let updatedFields;

            requireAuth.mockImplementationOnce((req, res, next) => {
                const mockUpdate = jest.fn((fields) => {
                    updatedFields = fields;
                    return {
                        eq: jest.fn().mockReturnValue({
                            select: jest.fn().mockReturnValue({
                                single: jest.fn().mockResolvedValue({
                                    data: { id: 'dom_1', url: 'https://example.com', group_id: null },
                                    error: null
                                })
                            })
                        })
                    };
                });

                req.userClient = { from: jest.fn().mockReturnValue({ update: mockUpdate }) };
                next();
            });

            const res = await request(app)
                .patch('/api/domains/dom_1')
                .send({ group_id: null });

            expect(res.status).toBe(200);
            expect(updatedFields).toHaveProperty('group_id', null);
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

            const res = await request(app).delete('/api/domains/d1dc36aa-4d47-4e21-a1a4-93d1f1473b4c');
            expect(res.status).toBe(200);
            expect(res.body.success).toBe(true);
            expect(res.body.message).toBe('Domain removed.');
        });

        it('answers 404, not 500, for a malformed id', async () => {
            requireAuth.mockImplementationOnce((req, res, next) => {
                req.userClient = { from: jest.fn() };
                next();
            });

            const res = await request(app).delete('/api/domains/not-a-uuid');
            expect(res.status).toBe(404);
            expect(res.body.error).toBe('DomainNotFound');
        });
    });
});
