'use strict';

const pino = require('pino');
const crypto = require('crypto');

const LOG_LEVEL = process.env.LOG_LEVEL || (process.env.NODE_ENV === 'production' ? 'info' : 'debug');

const logger = pino({
    level: LOG_LEVEL,
    ...(process.env.NODE_ENV !== 'production' && {
        transport: { target: 'pino-pretty', options: { colorize: true, translateTime: 'SYS:HH:MM:ss.l' } }
    }),
    base: { service: 'defacement-monitor' },
    timestamp: pino.stdTimeFunctions.isoTime,
    serializers: {
        err: pino.stdSerializers.err
    }
});

/**
 * Create a child logger scoped to a monitoring cycle.
 * @param {string} [cycleId] — Optional override; auto-generates a short ID if omitted.
 */
function createCycleLogger(cycleId) {
    const id = cycleId || crypto.randomBytes(4).toString('hex');
    return logger.child({ cycleId: id });
}

/**
 * Create a child logger scoped to a single domain check job.
 * @param {Object} opts
 * @param {string} opts.jobId — BullMQ job ID
 * @param {string} opts.domainId — Domain UUID
 * @param {string} opts.url — Domain URL
 * @param {string} [opts.cycleId] — Parent cycle ID
 */
function createJobLogger({ jobId, domainId, url, cycleId }) {
    return logger.child({ jobId, domainId, url, ...(cycleId && { cycleId }) });
}

module.exports = { logger, createCycleLogger, createJobLogger };
