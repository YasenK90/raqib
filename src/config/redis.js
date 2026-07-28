'use strict';

const Redis = require('ioredis');
const { logger } = require('./logger');

const log = logger.child({ component: 'redis' });

const redis = new Redis(process.env.REDIS_URL, {
    // Fail fast when Redis is down: don't queue commands or retry per-request,
    // so callers (e.g. the rate limiter) fall through to their fallback path
    // immediately instead of stalling on connection retries.
    maxRetriesPerRequest: 1,
    enableOfflineQueue: false,
    connectTimeout: 1000,
    retryStrategy(times) {
        // Keep trying to reconnect in the background, but with a capped delay.
        const delay = Math.min(times * 200, 5000);
        return delay;
    },
    enableReadyCheck: true,
    lazyConnect: false
});

redis.on('error', (err) => {
    log.error({ err }, 'Connection error');
});

redis.on('connect', () => {
    log.info('Connected');
});

module.exports = redis;
