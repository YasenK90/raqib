'use strict';

const Redis = require('ioredis');
const { logger } = require('./logger');

const log = logger.child({ component: 'redis' });

const redis = new Redis(process.env.REDIS_URL, {
    maxRetriesPerRequest: 3,
    retryStrategy(times) {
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
