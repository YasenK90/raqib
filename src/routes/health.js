'use strict';

const express = require('express');
const redis = require('../config/redis');

const router = express.Router();

// ============================================================================
// GET /health — Liveness probe with dependency status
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

    const httpCode = status.status === 'ok' ? 200 : 503;
    return res.status(httpCode).json(status);
});

module.exports = router;
