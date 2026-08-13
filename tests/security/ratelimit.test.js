'use strict';

/**
 * Rate Limiting & DoS Protection Security Tests
 *
 * Validates that rate limiters block excessive requests, fail closed when
 * Redis is unavailable, and that queue/cooldown protections prevent flooding.
 * Covers threat model items: D-1, D-5, DOS-1 through DOS-4
 */

const { rateLimiter } = require('../../src/middleware/rateLimiter');
const redis = require('../../src/config/redis');

// `status: 'ready'` is load-bearing — see the note in tests/unit/rateLimiter.test.js.
// Without it the middleware never reaches Redis and these assertions are vacuous.
jest.mock('../../src/config/redis', () => ({
    status: 'ready',
    eval: jest.fn(),
    set: jest.fn(),
    ttl: jest.fn(),
    incr: jest.fn(),
    expire: jest.fn(),
    on: jest.fn(),
    get: jest.fn(),
    ping: jest.fn().mockResolvedValue('PONG'),
    quit: jest.fn(),
}));

function buildReqResMocks(ip = '192.168.1.100') {
    return {
        req: { ip, connection: {} },
        res: {
            status: jest.fn().mockReturnThis(),
            json: jest.fn().mockReturnThis(),
            set: jest.fn(),
        },
        next: jest.fn(),
    };
}

describe('Rate Limiting & DoS Protection', () => {

    beforeEach(() => {
        jest.clearAllMocks();
    });

    // ── 1. Basic rate limiting enforcement ──────────────────────────────
    describe('token bucket enforcement', () => {
        it('allows requests within the standard limit (100/min)', async () => {
            redis.eval.mockResolvedValue([1, 99, 0]);
            const { req, res, next } = buildReqResMocks();

            const mw = rateLimiter('standard');
            await mw(req, res, next);

            expect(next).toHaveBeenCalled();
            expect(res.status).not.toHaveBeenCalled();
            expect(res.set).toHaveBeenCalledWith(expect.objectContaining({
                'X-RateLimit-Limit': '100',
                'X-RateLimit-Remaining': '99',
            }));
        });

        it('allows requests within the strict limit (5/min)', async () => {
            redis.eval.mockResolvedValue([1, 4, 0]);
            const { req, res, next } = buildReqResMocks();

            const mw = rateLimiter('strict');
            await mw(req, res, next);

            expect(next).toHaveBeenCalled();
            expect(res.set).toHaveBeenCalledWith(expect.objectContaining({
                'X-RateLimit-Limit': '5',
                'X-RateLimit-Remaining': '4',
            }));
        });

        it('blocks requests when standard limit is exceeded', async () => {
            redis.eval.mockResolvedValue([0, 0, 2000]);
            const { req, res, next } = buildReqResMocks();

            const mw = rateLimiter('standard');
            await mw(req, res, next);

            expect(next).not.toHaveBeenCalled();
            expect(res.status).toHaveBeenCalledWith(429);
            expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
                error: 'Too Many Requests',
            }));
            expect(res.set).toHaveBeenCalledWith('Retry-After', expect.any(String));
        });

        it('blocks requests when strict limit is exceeded', async () => {
            redis.eval.mockResolvedValue([0, 0, 5000]);
            const { req, res, next } = buildReqResMocks();

            const mw = rateLimiter('strict');
            await mw(req, res, next);

            expect(next).not.toHaveBeenCalled();
            expect(res.status).toHaveBeenCalledWith(429);
            expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
                error: 'Too Many Requests',
            }));
        });
    });

    // ── 2. Retry-After header correctness ───────────────────────────────
    describe('Retry-After header', () => {
        it('returns correct Retry-After in seconds (ceiling)', async () => {
            redis.eval.mockResolvedValue([0, 0, 1500]); // 1500ms
            const { req, res, next } = buildReqResMocks();

            const mw = rateLimiter('strict');
            await mw(req, res, next);

            expect(res.set).toHaveBeenCalledWith('Retry-After', '2'); // ceil(1500/1000)
        });

        it('returns Retry-After of 1 for sub-second waits', async () => {
            redis.eval.mockResolvedValue([0, 0, 500]); // 500ms
            const { req, res, next } = buildReqResMocks();

            const mw = rateLimiter('strict');
            await mw(req, res, next);

            expect(res.set).toHaveBeenCalledWith('Retry-After', '1'); // ceil(500/1000)
        });
    });

    // ── 3. Redis failure — fail closed with in-memory fallback ──────────
    describe('Redis failure handling (fail-closed)', () => {
        it('uses in-memory fallback when Redis throws', async () => {
            redis.eval.mockRejectedValue(new Error('ECONNREFUSED'));
            const { req, res, next } = buildReqResMocks();

            const mw = rateLimiter('standard');
            await mw(req, res, next);

            // First request should pass via in-memory fallback
            expect(next).toHaveBeenCalled();
        });

        it('blocks via in-memory fallback after exceeding limit', async () => {
            redis.eval.mockRejectedValue(new Error('ECONNREFUSED'));
            const mw = rateLimiter('strict'); // 5/min

            // Fire 6 requests from the same IP — 6th should be blocked
            for (let i = 0; i < 6; i++) {
                const { req, res, next } = buildReqResMocks('10.0.0.99');
                await mw(req, res, next);

                if (i < 5) {
                    expect(next).toHaveBeenCalled();
                } else {
                    // 6th request exceeds the strict limit of 5
                    expect(res.status).toHaveBeenCalledWith(429);
                    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
                        error: 'Too Many Requests',
                    }));
                }
            }
        });

        it('does NOT fail open — never calls next() without checking', async () => {
            // This is the critical D-1 fix: rate limiter must not silently pass
            // all traffic when Redis is down. The in-memory fallback enforces limits.
            redis.eval.mockRejectedValue(new Error('Redis OOM'));
            const mw = rateLimiter('strict');

            let blocked = false;
            for (let i = 0; i < 20; i++) {
                const { req, res, next } = buildReqResMocks('attacker-ip');
                await mw(req, res, next);
                if (res.status.mock.calls.length > 0 && res.status.mock.calls[0][0] === 429) {
                    blocked = true;
                    break;
                }
            }

            expect(blocked).toBe(true);
        });
    });

    // ── 4. Per-IP isolation ─────────────────────────────────────────────
    describe('per-IP isolation', () => {
        it('rate limits are per-IP, not global', async () => {
            // IP-A is rate limited
            redis.eval
                .mockResolvedValueOnce([0, 0, 3000])  // IP-A blocked
                .mockResolvedValueOnce([1, 50, 0]);    // IP-B allowed

            const mw = rateLimiter('standard');

            // Request from IP-A — blocked
            const r1 = buildReqResMocks('1.2.3.4');
            await mw(r1.req, r1.res, r1.next);
            expect(r1.res.status).toHaveBeenCalledWith(429);

            // Request from IP-B — allowed
            const r2 = buildReqResMocks('5.6.7.8');
            await mw(r2.req, r2.res, r2.next);
            expect(r2.next).toHaveBeenCalled();
        });
    });

    // ── 5. Rate limit response body ─────────────────────────────────────
    describe('rate limit response format', () => {
        it('includes retryAfterMs in response body', async () => {
            redis.eval.mockResolvedValue([0, 0, 3500]);
            const { req, res, next } = buildReqResMocks();

            const mw = rateLimiter('standard');
            await mw(req, res, next);

            expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
                error: 'Too Many Requests',
                retryAfterMs: 3500,
            }));
        });
    });

    // ── 6. Preset fallback ──────────────────────────────────────────────
    describe('preset configuration', () => {
        it('falls back to standard config for unknown preset', async () => {
            redis.eval.mockResolvedValue([1, 99, 0]);
            const { req, res, next } = buildReqResMocks();

            const mw = rateLimiter('nonexistent');
            await mw(req, res, next);

            expect(res.set).toHaveBeenCalledWith(expect.objectContaining({
                'X-RateLimit-Limit': '100',
            }));
        });
    });

    // ── 7. X-RateLimit headers always present ───────────────────────────
    describe('rate limit headers', () => {
        it('includes X-RateLimit-* headers on allowed requests', async () => {
            redis.eval.mockResolvedValue([1, 3, 0]);
            const { req, res, next } = buildReqResMocks();

            const mw = rateLimiter('strict');
            await mw(req, res, next);

            expect(res.set).toHaveBeenCalledWith(expect.objectContaining({
                'X-RateLimit-Limit': '5',
                'X-RateLimit-Remaining': '3',
                'X-RateLimit-Reset': expect.any(String),
            }));
        });

        it('includes X-RateLimit-* headers on blocked requests', async () => {
            redis.eval.mockResolvedValue([0, 0, 1000]);
            const { req, res, next } = buildReqResMocks();

            const mw = rateLimiter('strict');
            await mw(req, res, next);

            expect(res.set).toHaveBeenCalledWith(expect.objectContaining({
                'X-RateLimit-Limit': '5',
                'X-RateLimit-Remaining': '0',
            }));
        });
    });
});
