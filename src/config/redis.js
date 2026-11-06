'use strict';

// ioredis is `export =`-shaped: assert the module value to its class
// constructor so `new Redis(...)` types as a Redis instance.
const Redis = /** @type {typeof import('ioredis').Redis} */ (/** @type {*} */ (require('ioredis')));
const { logger } = require('./logger');

const log = logger.child({ component: 'redis' });

const redis = new Redis(/** @type {string} */ (process.env.REDIS_URL), {
    // Fail fast when Redis is down: don't queue commands or retry per-request,
    // so callers (e.g. the rate limiter) fall through to their fallback path
    // immediately instead of stalling on connection retries.
    maxRetriesPerRequest: 1,
    enableOfflineQueue: false,
    connectTimeout: 1000,
    /** @param {number} times */
    retryStrategy(times) {
        // Keep trying to reconnect in the background, but with a capped delay.
        const delay = Math.min(times * 200, 5000);
        return delay;
    },
    enableReadyCheck: true,
    lazyConnect: false
});

/** @param {Error} err */
redis.on('error', (err) => {
    log.error({ err }, 'Connection error');
});

redis.on('connect', () => {
    log.info('Connected');
});

/** @type {import('ioredis').Redis} */
module.exports = redis;
