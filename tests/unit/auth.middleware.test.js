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
            session: {},
            connection: {}
        };
        res = {
            status: jest.fn().mockReturnThis(),
            json: jest.fn()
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
        it('sets tokens and fingerprint on session', () => {
            stampSession(req, 'access_token_123', 'refresh_token_456');
            expect(req.session.accessToken).toBe('access_token_123');
            expect(req.session.refreshToken).toBe('refresh_token_456');
            expect(req.session.fingerprint).toBeDefined();
            expect(req.session.createdAt).toBeDefined();
        });
    });

    describe('requireAuth', () => {
        it('fails if no accessToken is provided', async () => {
            await requireAuth(req, res, next);
            expect(res.status).toHaveBeenCalledWith(401);
            expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ error: 'Unauthorized' }));
            expect(next).not.toHaveBeenCalled();
        });

        it('fails on fingerprint mismatch', async () => {
            req.session.accessToken = 'token_123';
            req.session.fingerprint = 'old_fingerprint';

            await requireAuth(req, res, next);
            expect(res.status).toHaveBeenCalledWith(401);
            expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ error: 'Session Invalidated' }));
            expect(req.session).toBeNull();
            expect(next).not.toHaveBeenCalled();
        });

        it('fails if Supabase rejects token', async () => {
            req.session.accessToken = 'invalid_token';
            const fingerprint = computeFingerprint(req);
            req.session.fingerprint = fingerprint;

            createUserClient.mockReturnValue({
                auth: {
                    getUser: jest.fn().mockResolvedValue({ data: { user: null }, error: new Error('Token expired') })
                }
            });

            await requireAuth(req, res, next);
            expect(res.status).toHaveBeenCalledWith(401);
            expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ error: 'Unauthorized' }));
            expect(req.session).toBeNull();
            expect(next).not.toHaveBeenCalled();
        });

        it('succeeds and attaches user when token is valid and fingerprint matches', async () => {
            req.session.accessToken = 'valid_token';
            const fingerprint = computeFingerprint(req);
            req.session.fingerprint = fingerprint;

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
