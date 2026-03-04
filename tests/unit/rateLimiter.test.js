const { rateLimiter } = require('../../src/middleware/rateLimiter');
const redis = require('../../src/config/redis');

jest.mock('../../src/config/redis', () => ({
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
});
