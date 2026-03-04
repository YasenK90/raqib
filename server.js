'use strict';

// Load environment variables first
require('dotenv').config();

const express = require('express');
const sessionConfig = require('./src/config/session');
const { helmetMiddleware, corsMiddleware } = require('./src/middleware/security');
const { rateLimiter } = require('./src/middleware/rateLimiter');

// ── Route imports ────────────────────────────────────────────────────────────
const billingRoutes = require('./src/routes/billing');
const domainRoutes = require('./src/routes/domains');
const healthRoutes = require('./src/routes/health');

const app = express();
const PORT = process.env.PORT || 3000;

// ============================================================================
// GLOBAL MIDDLEWARE STACK (order matters)
// ============================================================================

// 1. Security headers (Helmet CSP, HSTS, etc.)
app.use(helmetMiddleware());

// 2. CORS — strict single-origin policy
app.use(corsMiddleware());

// 3. Trust first proxy (needed for correct req.ip behind nginx/load balancer)
app.set('trust proxy', 1);

// 4. Session middleware (HttpOnly, Secure, SameSite=Strict cookies)
app.use(sessionConfig);

// 5. Body parsers
//    Note: billing webhook uses raw body, so mount that BEFORE json parser on its route
app.use('/api/billing/webhook', express.raw({ type: 'application/json' }));
app.use(express.json({ limit: '1mb' }));

// ============================================================================
// ROUTES
// ============================================================================

// Health check (no auth, no rate-limit)
app.use('/health', healthRoutes);

// Billing routes (has own strict rate-limiter internally)
app.use('/api/billing', billingRoutes);

// Domain management routes (auth + standard rate-limit handled internally)
app.use('/api/domains', domainRoutes);

// ============================================================================
// 404 HANDLER
// ============================================================================
app.use((req, res) => {
    res.status(404).json({
        error: 'Not Found',
        message: `Route ${req.method} ${req.path} does not exist.`
    });
});

// ============================================================================
// GLOBAL ERROR HANDLER
// ============================================================================
app.use((err, req, res, _next) => {
    // Log full error server-side
    console.error('[Server] Unhandled error:', err);

    // Never leak stack traces to the client
    res.status(err.status || 500).json({
        error: 'Internal Server Error',
        message: process.env.NODE_ENV === 'production'
            ? 'An unexpected error occurred.'
            : err.message
    });
});

// ============================================================================
// START SERVER
// ============================================================================
app.listen(PORT, () => {
    console.log(`\n══════════════════════════════════════════════════`);
    console.log(`  Defacement Monitor API — v1.0.0`);
    console.log(`  Environment : ${process.env.NODE_ENV || 'development'}`);
    console.log(`  Port        : ${PORT}`);
    console.log(`  CORS Origin : ${process.env.FRONTEND_URL}`);
    console.log(`══════════════════════════════════════════════════\n`);
});

module.exports = app;
