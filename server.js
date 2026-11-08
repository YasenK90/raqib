'use strict';

// Load environment variables first
require('dotenv').config();

// Sentry before anything else so earlier requires are covered.
const observability = require('./src/config/observability');
observability.initObservability({ serviceName: 'sentinel-api' });

const crypto = require('crypto');
const express = require('express');
const { helmetMiddleware, corsMiddleware } = require('./src/middleware/security');
const { contentLanguage } = require('./src/middleware/contentLanguage');
const { t } = require('./src/i18n');
const { logger } = require('./src/config/logger');

const log = logger.child({ component: 'server' });

// ── Route imports ────────────────────────────────────────────────────────────
const authRoutes = require('./src/routes/auth');
const billingRoutes = require('./src/routes/billing');
const groupRoutes = require('./src/routes/groups');
const domainRoutes = require('./src/routes/domains');
const baselineRoutes = require('./src/routes/baselines');
const healthRoutes = require('./src/routes/health');
const incidentRoutes = require('./src/routes/incidents');
const adminRoutes = require('./src/routes/admin');
const inviteRoutes = require('./src/routes/invites');
const notificationRoutes = require('./src/routes/notifications');
const maintenanceRoutes = require('./src/routes/maintenance');
const { startBillingCrons } = require('./src/worker/billingCron');
const { startReportCron } = require('./src/alerts/pdfReport');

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



// 5. Request ID + access log — one line per request with a stable id that
//    also rides the X-Request-Id response header and every error log from
//    that request, so a user report maps to exact log lines. Health probes
//    are logged at debug: an uptime monitor hitting /health every 30s must
//    not be the loudest thing in the log.
app.use((req, res, next) => {
    const requestId = req.get('x-request-id') || crypto.randomUUID();
    req.id = requestId;
    res.setHeader('X-Request-Id', requestId);
    const start = process.hrtime.bigint();
    res.on('finish', () => {
        const durationMs = Number(process.hrtime.bigint() - start) / 1e6;
        const entry = {
            requestId,
            method: req.method,
            path: req.originalUrl.split('?')[0],
            status: res.statusCode,
            durationMs: Math.round(durationMs)
        };
        if (req.path.startsWith('/health')) {
            log.debug(entry, 'request');
        } else {
            log.info(entry, 'request');
        }
    });
    next();
});

// 6. Body parsers
//    Note: billing webhook uses raw body, so mount that BEFORE json parser on its route
app.use('/api/billing/webhook', express.raw({ type: 'application/json' }));
app.use(express.json({ limit: '1mb' }));

// 6b. HTTP metrics (after body parsers; route label uses the matched pattern
// once available, falling back to the raw path). /metrics itself is skipped.
app.use((req, res, next) => {
    if (req.path.startsWith('/metrics')) return next();
    const start = process.hrtime.bigint();
    res.on('finish', () => {
        const seconds = Number(process.hrtime.bigint() - start) / 1e9;
        const route = req.route?.path || req.baseUrl || req.path;
        observability.observe(
            'sentinel_http_request_duration_seconds',
            'HTTP duration', { method: req.method, route }, seconds
        );
        observability.inc(
            'sentinel_http_requests_total', 'HTTP requests',
            { method: req.method, route, status: res.statusCode }
        );
    });
    next();
});

// 7. Content-Language — stamps the default on every response; requireAuth
//    overwrites it with the actor's locale once resolved.
app.use(contentLanguage);

// ============================================================================
// ROUTES
// ============================================================================

// Health check (no auth, no rate-limit)
app.use('/health', healthRoutes);

// Auth routes (signup, login, logout, refresh, me — has own strict rate-limiter)
app.use('/api/auth', authRoutes);

// Billing routes (has own strict rate-limiter internally)
app.use('/api/billing', billingRoutes);

// Group management routes (auth + standard rate-limit handled internally)
app.use('/api/groups', groupRoutes);

// Domain management routes (auth + standard rate-limit handled internally)
app.use('/api/domains', domainRoutes);

// Baseline management routes (auth + workspace + role check handled internally)
app.use('/api/baselines', baselineRoutes);

// Incident log routes (auth + standard rate-limit handled internally)
app.use('/api/incidents', incidentRoutes);

// Admin routes (auth + admin role check handled internally)
app.use('/api/admin', adminRoutes);

// Notification feed routes (auth + workspace header)
app.use('/api/notifications', notificationRoutes);

// Maintenance windows — alert suppression schedules (owner/admin to mutate)
app.use('/api/maintenance', maintenanceRoutes);

// Invite routes (mixed: workspace-scoped create/list/revoke + standalone accept)
app.use('/api', inviteRoutes);

// Public surfaces: status pages (GET /api/public/status/:slug, strict field
// allowlist) + workspace-scoped status-page CRUD for Settings (/api/status-page).
app.use('/api', require('./src/routes/public'));

// Public API: workspace keys (management at /api/keys) + the versioned
// read-only API at /api/v1 (authenticated by API key, not session).
app.use('/metrics', require('./src/routes/metrics'));

app.use('/api/keys', require('./src/routes/apiKeys'));
app.use('/api/audit-logs', require('./src/routes/auditLogs'));
app.use('/api/oncall', require('./src/routes/oncall'));

// Heartbeat pings: the customer's cron. Unauthenticated by design — the token
// IS the credential. Mounted before the JSON body parser (empty POST body).
app.use('/api/heartbeats', require('./src/routes/heartbeatPing'));
app.use('/api/v1', require('./src/routes/v1'));

// SSE incident stream (fetch-based consumption; EventSource can't send headers).
app.use('/api/events', require('./src/routes/events'));

// ============================================================================
// 404 HANDLER
// ============================================================================
app.use((req, res) => {
    res.status(404).json({
        error: 'Not Found',
        message: t('errors.generic.notFoundRoute', req.locale)
    });
});

// ============================================================================
// GLOBAL ERROR HANDLER
// ============================================================================
app.use((err, req, res, _next) => {
    // Log full error server-side
    log.error({ err, method: req.method, path: req.path }, 'Unhandled error');

    // Never leak stack traces to the client
    res.status(err.status || 500).json({
        error: 'Internal Server Error',
        // Never leak internals in production; the raw message is a dev aid only.
        message: process.env.NODE_ENV === 'production'
            ? t('errors.generic.internal', req.locale)
            : err.message
    });
});

// ============================================================================
// PROCESS-LEVEL SAFETY NET
// ----------------------------------------------------------------------------
// Node ≥ 22 makes unhandled rejections fatal. The API must log and keep serving
// (a failed webhook parse must not take down every tenant), so both channels are
// handled here. uncaughtException continues only because the alternative — dying
// between SIGTERM and container restart — drops more requests than it protects;
// the healthcheck still catches a genuinely wedged process.
// ============================================================================
process.on('unhandledRejection', (reason) => {
    log.error({ err: reason }, 'Unhandled promise rejection');
});
process.on('uncaughtException', (err) => {
    log.error({ err }, 'Uncaught exception — continuing (see THREAT_MODEL notes on crash policy)');
});

// ============================================================================
// START SERVER
// ============================================================================
if (process.env.NODE_ENV !== 'test') {
    const server = app.listen(PORT, () => {
        log.info({
            version: '1.0.0',
            env: process.env.NODE_ENV || 'development',
            port: PORT,
            corsOrigin: process.env.FRONTEND_URL
        }, 'Defacement Monitor API started');

        // Start billing cron jobs alongside the server
        startBillingCrons();

        // Start weekly PDF report cron
        startReportCron();
    });

    // Graceful shutdown: stop accepting, finish in-flight responses, then exit.
    for (const signal of ['SIGTERM', 'SIGINT']) {
        process.on(signal, () => {
            log.info({ signal }, 'Shutting down');
            server.close(() => process.exit(0));
            // Force the exit if connections refuse to drain.
            setTimeout(() => process.exit(1), 10000).unref();
        });
    }
}

module.exports = app;
