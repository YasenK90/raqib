'use strict';

// GET /metrics — Prometheus exposition (loopback/internal only; Caddy does
// not expose it — see the Caddyfile matcher). Auth is deliberately absent:
// scrapers run on the host network.

const express = require('express');
const observability = require('../config/observability');
const { readStatus } = require('../worker/heartbeat');
const { domainCheckQueue } = require('../worker/queue');
const { logger } = require('../config/logger');

const log = logger.child({ component: 'metrics' });
const router = express.Router();

// Registered once at module load (idempotent in prom-client).
observability.inc('sentinel_info', 'Build info', { version: '1.0.0' });

// Which region THIS process probes from — Prometheus aggregates per-region
// worker health by summing heartbeat-age gauges over this label.
try {
    const { WORKER_REGION, isMultiRegion } = require('../worker/regions');
    observability.inc('sentinel_region_info', 'Probe region of this worker process', { region: WORKER_REGION });
    if (isMultiRegion()) {
        logger.info({ region: WORKER_REGION, regions: require('../worker/regions').REGIONS }, 'Multi-region worker metrics labeled');
    }
} catch { /* regions module unavailable in odd contexts */ }

router.get('/', async (_req, res) => {
    try {
        // Live gauges re-read per scrape: queue depth + worker heartbeat age.
        try {
            const counts = await domainCheckQueue.getJobCounts('waiting', 'active', 'delayed');
            observability.registry
                .getSingleMetric('sentinel_queue_waiting')
                ?.set(counts.waiting || 0);
            observability.registry
                .getSingleMetric('sentinel_queue_active')
                ?.set(counts.active || 0);
        } catch { /* queue unavailable — gauges keep last value */ }

        try {
            const worker = await readStatus();
            const ageSec = worker.lastBeat
                ? (Date.now() - new Date(worker.lastBeat).getTime()) / 1000
                : -1;
            observability.registry
                .getSingleMetric('sentinel_worker_heartbeat_age_seconds')
                ?.set(ageSec);
        } catch { /* heartbeat unavailable */ }

        const body = await observability.render();
        res.set('Content-Type', observability.contentType);
        return res.status(200).send(body);
    } catch (err) {
        log.error({ err }, 'Metrics error');
        return res.status(500).json({ error: 'Internal Server Error' });
    }
});

module.exports = router;
