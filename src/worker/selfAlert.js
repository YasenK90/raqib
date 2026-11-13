'use strict';

// ============================================================================
// Self-alerting — the product watches itself
// ----------------------------------------------------------------------------
// The runbook says "point an uptime monitor at /health/worker" — but until an
// external monitor exists, the worker checks its own vitals on a cron and
// emails OPS_EMAIL via the existing SMTP transport when:
//   * the check queue stays above QUEUE_DEPTH_ALERT for 3 consecutive sweeps
//   * the worker heartbeat is stale (which shouldn't happen — this runs there)
//
// Consecutive-cycle tracking lives in Redis so restarts don't reset it, and
// alerts re-notify at most once per hour (SELF_ALERT_COOLDOWN_S).
// ============================================================================

const cron = require('node-cron');
const nodemailer = require('nodemailer');
const redis = require('../config/redis');
const { domainCheckQueue } = require('./queue');
const { readStatus } = require('./heartbeat');
const { logger } = require('../config/logger');

const log = logger.child({ component: 'self-alert' });

const CRON = process.env.SELF_ALERT_CRON || '*/5 * * * *';
const QUEUE_DEPTH_ALERT = parseInt(process.env.QUEUE_DEPTH_ALERT, 10) || 200;
const CONSECUTIVE_CYCLES = 3;
const COOLDOWN_S = parseInt(process.env.SELF_ALERT_COOLDOWN_S, 10) || 3600;

const transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: parseInt(process.env.SMTP_PORT, 10) || 587,
    secure: false,
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 20000,
    auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
});

async function alert(subject, body) {
    if (!process.env.OPS_EMAIL || !process.env.SMTP_HOST) {
        log.warn({ subject }, 'Self-alert skipped (OPS_EMAIL or SMTP_HOST not set)');
        return;
    }
    const last = await redis.get('self-alert:last-sent').catch(() => null);
    if (last && Date.now() - Number(last) < COOLDOWN_S * 1000) {
        log.info({ subject }, 'Self-alert suppressed by cooldown');
        return;
    }
    await transporter.sendMail({
        from: process.env.SMTP_FROM || process.env.SMTP_USER,
        to: process.env.OPS_EMAIL,
        subject: `[Sentinel] ${subject}`,
        text: body,
    });
    await redis.set('self-alert:last-sent', Date.now()).catch(() => {});
    log.warn({ subject }, 'Self-alert sent');
}

async function check() {
    // 1. Queue depth over consecutive cycles
    let waiting = 0;
    try {
        const counts = await domainCheckQueue.getJobCounts('waiting');
        waiting = counts.waiting || 0;
    } catch (err) {
        log.debug({ err }, 'Queue depth unavailable');
        return;
    }

    const depthKey = 'self-alert:queue-depth-cycles';
    if (waiting > QUEUE_DEPTH_ALERT) {
        const cycles = await redis.incr(depthKey).catch(() => 0);
        if (cycles >= CONSECUTIVE_CYCLES) {
            await alert(
                `Check queue backlog: ${waiting} waiting`,
                `The domain-check queue has held more than ${QUEUE_DEPTH_ALERT} waiting jobs for ${cycles} consecutive sweeps. The worker may be wedged or undersized — check /health/worker and the worker container logs.`
            );
            await redis.del(depthKey).catch(() => {});
        }
    } else {
        await redis.del(depthKey).catch(() => {});
    }

    // 2. Own heartbeat staleness (this process IS the worker; a stale heartbeat
    // here means the heartbeat timer itself died).
    const status = await readStatus().catch(() => null);
    if (status && !status.alive) {
        await alert(
            'Worker heartbeat stale',
            `The worker heartbeat is stale (${JSON.stringify(status)}). The cron scheduler may have died — check the worker container.`
        );
    }
}

function startSelfAlert() {
    if (!process.env.OPS_EMAIL) {
        log.info('Self-alerting disabled (OPS_EMAIL not set)');
        return null;
    }
    log.info({ cron: CRON, queueDepthAlert: QUEUE_DEPTH_ALERT }, 'Starting self-alerting');
    return cron.schedule(CRON, () => check().catch(err => log.error({ err }, 'Self-alert check failed')), {
        timezone: 'Asia/Dubai',
    });
}

module.exports = { startSelfAlert, check };
