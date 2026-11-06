'use strict';

const { Queue } = require('bullmq');
const { queueNameFor } = require('./regions');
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

const DEFAULT_JOB_OPTIONS = {
    attempts: 2,
    backoff: { type: 'fixed', delay: 5000 },
    removeOnComplete: { age: 3600, count: 1000 },
    removeOnFail: { age: 86400, count: 5000 }
};

const domainCheckQueue = new Queue(QUEUE_NAME, {
    connection: createRedisConnection(),
    defaultJobOptions: DEFAULT_JOB_OPTIONS
});

// Multi-region: one queue per region (`domain-checks:primary`,
// `domain-checks:fra`, …). Handles are cached — BullMQ queues are expensive.
// Single-region deployments never build any of these: queueNameFor returns
// the legacy name and everything keeps using domainCheckQueue.
const regionQueues = new Map();

/**
 * The queue handle for one region's jobs.
 * @param {string} region
 * @returns {Queue}
 */
function queueFor(region) {
    const name = queueNameFor(region);
    if (name === QUEUE_NAME) return domainCheckQueue;
    if (!regionQueues.has(name)) {
        regionQueues.set(name, new Queue(name, {
            connection: createRedisConnection(),
            defaultJobOptions: DEFAULT_JOB_OPTIONS
        }));
    }
    return regionQueues.get(name);
}

/**
 * Job counts summed across every configured region's queue. Single-region:
 * identical to reading domainCheckQueue directly.
 */
async function getAggregateJobCounts(...types) {
    const { queueNameFor, REGIONS, isMultiRegion } = require('./regions');
    const names = isMultiRegion() ? [...new Set(REGIONS.map(r => queueNameFor(r)))] : [QUEUE_NAME];
    const totals = {};
    for (const type of types) totals[type] = 0;
    for (const name of names) {
        const q = name === QUEUE_NAME ? domainCheckQueue : queueFor(name.split(':').pop());
        const counts = await q.getJobCounts(...types);
        for (const type of types) totals[type] += counts[type] || 0;
    }
    return totals;
}

domainCheckQueue.on('error', (err) => {
    logger.error({ err }, 'Domain check queue error');
});

module.exports = { domainCheckQueue, createRedisConnection, QUEUE_NAME, queueFor, getAggregateJobCounts, queueNameFor };
