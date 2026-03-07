'use strict';

const { Queue, Worker, QueueScheduler } = require('bullmq');
const Redis = require('ioredis');
const { logger } = require('../config/logger');

const REDIS_URL = process.env.REDIS_URL || 'redis://127.0.0.1:6379';

/**
 * Shared IORedis connection factory for BullMQ.
 * BullMQ requires separate connections for Queue vs Worker.
 */
function createRedisConnection() {
    return new Redis(REDIS_URL, {
        maxRetriesPerRequest: null,   // Required by BullMQ
        enableReadyCheck: false       // Required by BullMQ
    });
}

const QUEUE_NAME = 'domain-checks';

const domainCheckQueue = new Queue(QUEUE_NAME, {
    connection: createRedisConnection(),
    defaultJobOptions: {
        attempts: 2,
        backoff: { type: 'fixed', delay: 5000 },
        removeOnComplete: { age: 3600, count: 1000 },
        removeOnFail: { age: 86400, count: 5000 }
    }
});

domainCheckQueue.on('error', (err) => {
    logger.error({ err }, 'Domain check queue error');
});

module.exports = { domainCheckQueue, createRedisConnection, QUEUE_NAME };
