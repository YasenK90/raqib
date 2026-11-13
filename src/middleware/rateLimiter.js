'use strict';

const redis = require('../config/redis');
const { t } = require('../i18n');
const { logger } = require('../config/logger');

const log = logger.child({ component: 'rateLimiter' });

// In-memory fallback when Redis is unavailable (fail-closed, not fail-open)
const inMemoryFallback = new Map();

// ── Lua script for atomic token-bucket consumption ──────────────────────────
// Atomically checks and decrements the bucket. Returns [allowed (0/1), remaining, retryAfterMs].
const TOKEN_BUCKET_SCRIPT = `
local key = KEYS[1]
local max_tokens = tonumber(ARGV[1])
local refill_rate = tonumber(ARGV[2])
local now = tonumber(ARGV[3])

local bucket = redis.call('HMGET', key, 'tokens', 'last_refill')
local tokens = tonumber(bucket[1])
local last_refill = tonumber(bucket[2])

if tokens == nil then
    tokens = max_tokens
    last_refill = now
end

local elapsed = now - last_refill
local new_tokens = math.min(max_tokens, tokens + (elapsed * refill_rate / 1000))
local retry_after = 0

if new_tokens >= 1 then
    new_tokens = new_tokens - 1
    redis.call('HMSET', key, 'tokens', new_tokens, 'last_refill', now)
    redis.call('PEXPIRE', key, math.ceil(max_tokens / refill_rate * 1000) + 1000)
    return {1, math.floor(new_tokens), 0}
else
    local time_for_token = math.ceil((1 - new_tokens) / refill_rate * 1000)
    redis.call('HMSET', key, 'tokens', new_tokens, 'last_refill', now)
    redis.call('PEXPIRE', key, time_for_token + 1000)
    return {0, 0, time_for_token}
end
`;

/**
 * Token-bucket rate limiter backed by Redis.
 *
 * @param {'strict'|'standard'} preset — 'strict' = 5/min (auth/billing), 'standard' = 100/min
 * @param {string} [scope] — route name; separate buckets stop a NAT'd office's
 *   five failed logins from also locking out password resets from the same IP
 */
function rateLimiter(preset = 'standard', scope = 'shared', { keyBy = null } = {}) {
    const config = {
        strict: { maxTokens: 5, refillRate: 5 / 60 },     // 5 per 60s
        standard: { maxTokens: 100, refillRate: 100 / 60 }    // 100 per 60s
    };

    const { maxTokens, refillRate } = config[preset] || config.standard;

    return async (req, res, next) => {
        // Key by IP + preset + route scope for granular limiting; `keyBy`
        // overrides the identifier once auth has run (e.g. per-API-key on v1,
        // so NAT'd consumers don't share a bucket).
        const identifier = keyBy
            ? (keyBy(req) || req.ip || req.connection.remoteAddress || 'unknown')
            : (req.ip || req.connection.remoteAddress || 'unknown');
        const key = `rl:${preset}:${scope}:${identifier}`;
        const now = Date.now();

        // Skip Redis entirely when not ready — avoids stalling on connection retries
        if (redis.status !== 'ready') {
            const entry = inMemoryFallback.get(key);
            if (entry && now - entry.start < 60000) {
                entry.count++;
                if (entry.count > maxTokens) {
                    const retryAfter = Math.ceil((60000 - (now - entry.start)) / 1000);
                    res.set('Retry-After', String(retryAfter));
                    return res.status(429).json({
                        error: 'Too Many Requests',
                        message: t('errors.generic.rateLimited', req.locale, { seconds: retryAfter })
                    });
                }
            } else {
                inMemoryFallback.set(key, { count: 1, start: now });
            }

            // Evict stale entries periodically (prevent memory leak) — the Redis
            // path below does this in its own catch, but this branch can run for
            // hours while Redis is down.
            if (inMemoryFallback.size > 10000) {
                for (const [k, v] of inMemoryFallback) {
                    if (now - v.start > 60000) inMemoryFallback.delete(k);
                }
            }

            return next();
        }

        try {
            const result = await redis.eval(
                TOKEN_BUCKET_SCRIPT,
                1,
                key,
                maxTokens,
                refillRate,
                now
            );

            const [allowed, remaining, retryAfter] = result;

            res.set({
                'X-RateLimit-Limit': String(maxTokens),
                'X-RateLimit-Remaining': String(remaining),
                'X-RateLimit-Reset': String(Math.ceil(now / 1000) + Math.ceil(maxTokens / refillRate))
            });

            if (!allowed) {
                res.set('Retry-After', String(Math.ceil(retryAfter / 1000)));
                return res.status(429).json({
                    error: 'Too Many Requests',
                    message: t('errors.generic.rateLimited', req.locale, { seconds: Math.ceil(retryAfter / 1000) }),
                    retryAfterMs: retryAfter
                });
            }

            next();
        } catch (err) {
            // Redis down — fail closed with in-memory fallback
            log.warn({ err, ip: identifier }, 'Redis error, using in-memory fallback');

            const now = Date.now();
            const windowMs = 60000;
            const entry = inMemoryFallback.get(key);

            if (entry && now - entry.start < windowMs) {
                entry.count++;
                if (entry.count > maxTokens) {
                    const retryAfter = Math.ceil((windowMs - (now - entry.start)) / 1000);
                    res.set('Retry-After', String(retryAfter));
                    return res.status(429).json({
                        error: 'Too Many Requests',
                        message: t('errors.generic.rateLimited', req.locale, { seconds: retryAfter })
                    });
                }
            } else {
                inMemoryFallback.set(key, { count: 1, start: now });
            }

            // Evict stale entries periodically (prevent memory leak)
            if (inMemoryFallback.size > 10000) {
                for (const [k, v] of inMemoryFallback) {
                    if (now - v.start > windowMs) inMemoryFallback.delete(k);
                }
            }

            next();
        }
    };
}

module.exports = { rateLimiter };
