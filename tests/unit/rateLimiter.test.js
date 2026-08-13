const { rateLimiter } = require('../../src/middleware/rateLimiter');
const redis = require('../../src/config/redis');

// `status` is required, not decorative: rateLimiter short-circuits to the
// in-memory fallback whenever `redis.status !== 'ready'`. A mock without it
// leaves status undefined, so every test below would take the fallback path,
// never call redis.eval, and assert nothing about the Redis path.
jest.mock('../../src/config/redis', () => ({
    status: 'ready',
    eval: jest.fn()
}));

describe('Rate Limiter', () => {
    let req, res, next;

    beforeEach(() => {
        req = {
            ip: '192.168.1.100',
            connection: {}
        };
        res = {
            status: jest.fn().mockReturnThis(),
            json: jest.fn(),
            set: jest.fn()
        };
        next = jest.fn();
        jest.clearAllMocks();
    });

    it('allows request when within limit', async () => {
        // Mock redis.eval returning [allowed (1), remaining (99), retryAfter (0)]
        redis.eval.mockResolvedValue([1, 99, 0]);

        const mw = rateLimiter('standard');
        await mw(req, res, next);

        expect(redis.eval).toHaveBeenCalled();
        expect(res.set).toHaveBeenCalledWith(expect.objectContaining({
            'X-RateLimit-Limit': '100',
            'X-RateLimit-Remaining': '99'
        }));
        expect(next).toHaveBeenCalled();
        expect(res.status).not.toHaveBeenCalled();
    });

    it('blocks request when limit exceeded', async () => {
        // Mock redis.eval returning [allowed (0), remaining (0), retryAfter (1500ms)]
        redis.eval.mockResolvedValue([0, 0, 1500]);

        const mw = rateLimiter('strict');
        await mw(req, res, next);

        expect(redis.eval).toHaveBeenCalled();
        expect(res.set).toHaveBeenCalledWith(expect.objectContaining({
            'X-RateLimit-Limit': '5',
            'X-RateLimit-Remaining': '0'
        }));
        expect(res.set).toHaveBeenCalledWith('Retry-After', '2'); // Math.ceil(1500/1000)
        expect(res.status).toHaveBeenCalledWith(429);
        expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
            error: 'Too Many Requests'
        }));
        expect(next).not.toHaveBeenCalled();
    });

    it('fails open if Redis throws an error', async () => {
        redis.eval.mockRejectedValue(new Error('Redis connection failed'));

        const mw = rateLimiter('standard');
        await mw(req, res, next);

        expect(redis.eval).toHaveBeenCalled();
        expect(next).toHaveBeenCalled(); // Should proceed despite error
        expect(res.status).not.toHaveBeenCalled();
    });

    describe('when Redis is not connected', () => {
        // Guards the short-circuit added alongside the enableOfflineQueue:false
        // change in src/config/redis.js. Untested until now, which is how a
        // mock missing `status` silently disabled 15 assertions.
        afterEach(() => { redis.status = 'ready'; });

        it('skips Redis entirely and enforces the limit in memory', async () => {
            redis.status = 'connecting';
            const mw = rateLimiter('strict'); // 5/min
            const ip = '203.0.113.7';         // fresh IP: fallback Map is module-level

            for (let i = 0; i < 5; i++) {
                const r = {
                    req: { ip, connection: {} },
                    res: { status: jest.fn().mockReturnThis(), json: jest.fn(), set: jest.fn() },
                    next: jest.fn()
                };
                await mw(r.req, r.res, r.next);
                expect(r.next).toHaveBeenCalled();
                expect(r.res.status).not.toHaveBeenCalled();
            }

            // 6th request in the same window exceeds the strict limit
            const sixth = {
                req: { ip, connection: {} },
                res: { status: jest.fn().mockReturnThis(), json: jest.fn(), set: jest.fn() },
                next: jest.fn()
            };
            await mw(sixth.req, sixth.res, sixth.next);

            expect(sixth.res.status).toHaveBeenCalledWith(429);
            expect(sixth.next).not.toHaveBeenCalled();
            expect(sixth.res.set).toHaveBeenCalledWith('Retry-After', expect.any(String));
            expect(redis.eval).not.toHaveBeenCalled(); // never touched Redis
        });
    });
});
