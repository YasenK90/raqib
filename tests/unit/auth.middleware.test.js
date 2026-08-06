const { requireAuth, computeFingerprint, stampSession } = require('../../src/middleware/auth');
const { createUserClient } = require('../../src/config/supabase');

jest.mock('../../src/config/supabase', () => ({
    createUserClient: jest.fn()
}));

describe('Auth Middleware', () => {
    let req, res, next;

    beforeEach(() => {
        req = {
            ip: '192.168.1.100',
            get: jest.fn().mockImplementation((header) => {
                if (header.toLowerCase() === 'user-agent') return 'Mozilla/5.0';
                return undefined;
            }),
            headers: {},
            connection: {}
        };
        res = {
            status: jest.fn().mockReturnThis(),
            json: jest.fn(),
            // requireAuth stamps Content-Language from the resolved locale.
            // Real Express responses always have setHeader; the double needs it too.
            setHeader: jest.fn()
        };
        next = jest.fn();
        jest.clearAllMocks();
    });

    describe('computeFingerprint', () => {
        it('computes deterministic hash based on IP and User-Agent', () => {
            const hash1 = computeFingerprint(req);
            const hash2 = computeFingerprint(req);
            expect(hash1).toBe(hash2);
            expect(typeof hash1).toBe('string');
            expect(hash1.length).toBe(64); // SHA-256 hex length
        });

        it('computes different hash for different IPs', () => {
            const hash1 = computeFingerprint(req);
            req.ip = '10.0.0.1';
            const hash2 = computeFingerprint(req);
            expect(hash1).not.toBe(hash2);
        });

        it('falls back to empty strings gracefully', () => {
            req.ip = undefined;
            req.get.mockReturnValue(undefined);
            expect(() => computeFingerprint(req)).not.toThrow();
        });
    });

    describe('stampSession', () => {
        it('is deprecated and acts as a no-op', () => {
            stampSession(req, 'access_token_123', 'refresh_token_456');
            // Since it's a no-op, we just ensure it doesn't throw
            expect(true).toBe(true);
        });
    });

    describe('requireAuth', () => {
        it('fails if no Authorization header is provided', async () => {
            await requireAuth(req, res, next);
            expect(res.status).toHaveBeenCalledWith(401);
            expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ error: 'Unauthorized' }));
            expect(next).not.toHaveBeenCalled();
        });

        it('fails if Supabase rejects token', async () => {
            req.headers.authorization = 'Bearer invalid_token';

            createUserClient.mockReturnValue({
                auth: {
                    getUser: jest.fn().mockResolvedValue({ data: { user: null }, error: new Error('Token expired') })
                }
            });

            await requireAuth(req, res, next);
            expect(res.status).toHaveBeenCalledWith(401);
            expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ error: 'Unauthorized' }));
            expect(next).not.toHaveBeenCalled();
        });

        it('succeeds and attaches user when token is valid', async () => {
            req.headers.authorization = 'Bearer valid_token';

            const mockUser = { id: 'user_123', email: 'test@example.com' };
            const mockUserClient = {
                auth: {
                    getUser: jest.fn().mockResolvedValue({ data: { user: mockUser }, error: null })
                }
            };
            createUserClient.mockReturnValue(mockUserClient);

            await requireAuth(req, res, next);

            expect(next).toHaveBeenCalled();
            expect(req.user).toEqual(mockUser);
            expect(req.accessToken).toBe('valid_token');
            expect(req.userClient).toBe(mockUserClient);
        });
    });
});
