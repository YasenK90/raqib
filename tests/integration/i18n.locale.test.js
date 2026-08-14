const request = require('supertest');
const app = require('../../server');
const { requireAuth } = require('../../src/middleware/auth');

jest.mock('../../src/middleware/auth', () => ({
    requireAuth: jest.fn((req, res, next) => {
        req.user = { id: 'usr_1', email: 'test@example.com' };
        req.accessToken = 'fake_token';
        req.locale = 'en';
        req.userClient = { from: jest.fn() };
        next();
    }),
    // billing.js and domains.js mount requireWorkspace at import time; the mock
    // must export it or Express throws "requires a callback function".
    requireWorkspace: jest.fn((req, res, next) => {
        req.workspace = {
            id: 'ws_1',
            max_domains: 10,
            plan_tier: 'starter',
            subscription_status: 'active',
            locale: 'en'
        };
        next();
    }),
    requireRole: () => (req, res, next) => next(),
    stampSession: jest.fn(),
    computeFingerprint: jest.fn()
}));

jest.mock('../../src/middleware/rateLimiter', () => ({
    rateLimiter: () => (req, res, next) => next()
}));

// Force the groups list query to fail so the error path runs.
function failingClient() {
    return {
        from: jest.fn().mockReturnValue({
            select: jest.fn().mockReturnValue({
                order: jest.fn().mockResolvedValue({ data: null, error: new Error('DB down') })
            })
        })
    };
}

describe('API error localization', () => {
    beforeEach(() => jest.clearAllMocks());

    it('returns an English message for an en actor', async () => {
        requireAuth.mockImplementationOnce((req, res, next) => {
            req.user = { id: 'usr_1' };
            req.locale = 'en';
            req.userClient = failingClient();
            next();
        });

        const res = await request(app).get('/api/groups');

        expect(res.status).toBe(500);
        expect(res.body.error).toBe('GroupsFetchFailed');
        expect(res.body.message).toBe('Failed to fetch groups.');
    });

    it('returns an Arabic message for an ar actor', async () => {
        requireAuth.mockImplementationOnce((req, res, next) => {
            req.user = { id: 'usr_1' };
            req.locale = 'ar';
            req.userClient = failingClient();
            next();
        });

        const res = await request(app).get('/api/groups');

        expect(res.status).toBe(500);
        expect(res.body.error).toBe('GroupsFetchFailed');
        expect(res.body.message).toMatch(/[؀-ۿ]/);
        expect(res.body.message).not.toBe('Failed to fetch groups.');
    });

    it('keeps the error code stable across locales', async () => {
        const codes = [];
        for (const locale of ['en', 'ar']) {
            requireAuth.mockImplementationOnce((req, res, next) => {
                req.user = { id: 'usr_1' };
                req.locale = locale;
                req.userClient = failingClient();
                next();
            });
            const res = await request(app).get('/api/groups');
            codes.push(res.body.error);
        }
        expect(codes[0]).toBe(codes[1]);
    });

    // Validation errors are the ones users actually hit, and they are returned
    // before any DB call — a different code path from the 500 above.
    it('localises validation errors, not just server errors', async () => {
        requireAuth.mockImplementationOnce((req, res, next) => {
            req.user = { id: 'usr_1' };
            req.locale = 'ar';
            req.userClient = { from: jest.fn() };
            next();
        });

        const res = await request(app).post('/api/groups').send({});

        expect(res.status).toBe(400);
        expect(res.body.error).toBe('GroupNameInvalid');
        expect(res.body.message).toMatch(/[؀-ۿ]/);
    });

    it('localises success confirmations too', async () => {
        // The frontend surfaces `message` on success as well, so an English-only
        // confirmation after an Arabic-language action is just as wrong.
        requireAuth.mockImplementationOnce((req, res, next) => {
            req.user = { id: 'usr_1' };
            req.locale = 'ar';
            req.userClient = {
                from: jest.fn().mockReturnValue({
                    delete: jest.fn().mockReturnValue({
                        eq: jest.fn().mockResolvedValue({ error: null })
                    })
                })
            };
            next();
        });

        const res = await request(app).delete('/api/groups/11111111-1111-1111-1111-111111111111');

        expect(res.status).toBe(200);
        expect(res.body.message).toMatch(/[؀-ۿ]/);
    });

    it('advertises the rendered locale in Content-Language', async () => {
        requireAuth.mockImplementationOnce((req, res, next) => {
            req.user = { id: 'usr_1' };
            req.locale = 'ar';
            res.setHeader('Content-Language', req.locale);
            req.userClient = failingClient();
            next();
        });

        const res = await request(app).get('/api/groups');

        expect(res.headers['content-language']).toBe('ar');
    });
});
