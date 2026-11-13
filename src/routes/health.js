'use strict';

const express = require('express');
const redis = require('../config/redis');
const { readStatus } = require('../worker/heartbeat');
const { domainCheckQueue } = require('../worker/queue');

const router = express.Router();

// ============================================================================
// GET /health — API liveness probe with dependency status
//
// Deliberately does NOT fail when the worker is down. This is the endpoint
// docker-compose uses for the `api` container's healthcheck, and the `worker`
// service declares `depends_on: api: service_healthy` — so 503-ing here on
// worker death would mark the API unhealthy and block the worker from ever
// starting back up. Worker state is reported for observability; the endpoint
// that alerts on it is /health/worker below.
// ============================================================================
router.get('/', async (req, res) => {
    const status = { status: 'ok', uptime: process.uptime(), timestamp: new Date().toISOString() };

    // Check Redis connectivity
    try {
        await redis.ping();
        status.redis = 'connected';
    } catch {
        status.redis = 'disconnected';
        status.status = 'degraded';
    }

    // Informational — never changes the HTTP code. See the note above.
    status.worker = await readStatus();

    // Queue depth: the fastest way to see "checks are being enqueued faster
    // than the worker drains them" without opening BullMQ's dashboard. Never
    // gates the health code — a full queue is an observability signal, and
    // failing the API healthcheck over it would restart the wrong container.
    try {
        const counts = await domainCheckQueue.getJobCounts('waiting', 'active', 'delayed');
        status.queue = {
            waiting: counts.waiting || 0,
            active: counts.active || 0,
            delayed: counts.delayed || 0
        };
    } catch {
        status.queue = 'unavailable';
    }

    const httpCode = status.status === 'ok' ? 200 : 503;
    return res.status(httpCode).json(status);
});

// ============================================================================
// GET /health/worker — the URL to point an external uptime monitor at
//
// 503 when the monitoring worker has stopped publishing heartbeats. Without
// this, a dead or wedged worker is invisible: the site loads, the dashboard
// renders, and nothing is being checked. `pgrep` in the container healthcheck
// cannot catch that, because a process hung on a Puppeteer page still exists.
// ============================================================================
router.get('/worker', async (req, res) => {
    const worker = await readStatus();
    return res.status(worker.alive ? 200 : 503).json({
        status: worker.alive ? 'ok' : 'stale',
        worker,
        timestamp: new Date().toISOString(),
    });
});

module.exports = router;
