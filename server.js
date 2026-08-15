'use strict';

// Load environment variables first
require('dotenv').config();

const express = require('express');
const sessionConfig = require('./src/config/session');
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

// 4. Session middleware (HttpOnly, Secure, SameSite=Strict cookies)
app.use(sessionConfig);

// 5. Body parsers
//    Note: billing webhook uses raw body, so mount that BEFORE json parser on its route
app.use('/api/billing/webhook', express.raw({ type: 'application/json' }));
app.use(express.json({ limit: '1mb' }));

// 6. Content-Language — stamps the default on every response; requireAuth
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
// START SERVER
// ============================================================================
if (process.env.NODE_ENV !== 'test') {
    app.listen(PORT, () => {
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
}

module.exports = app;
