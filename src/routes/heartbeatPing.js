'use strict';

const express = require('express');
const { handlePing } = require('../worker/heartbeatMonitor');
const { rateLimiter } = require('../middleware/rateLimiter');
const { logger } = require('../config/logger');

const log = logger.child({ component: 'heartbeat-ping' });
const router = express.Router();

// POST /api/heartbeats/:token — the customer's cron calls this. Deliberately
// dumb and unauthenticated (the token IS the credential), but not unbounded:
// each ping is a Supabase write, so a flood is a noisy-neighbor problem.
// Legitimate pings are ≤1/period (≥1/min) per heartbeat — 100/min/IP is free.
router.post('/:token', rateLimiter('standard', 'heartbeat-ping'), (req, res) => {
    const { token } = req.params;
    if (!/^hb_[0-9a-f]{48}$/.test(token)) {
        return res.status(404).json({ error: 'NotFound' });
    }
    handlePing(token, res).catch(err => {
        log.error({ err }, 'Heartbeat ping error');
        res.status(500).json({ error: 'Internal Server Error' });
    });
});

module.exports = router;
