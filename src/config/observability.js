'use strict';

// ============================================================================
// Observability — Sentry + Prometheus metrics, both env-gated
// ----------------------------------------------------------------------------
// Sentry captures application errors (backend + worker + frontend) when
// SENTRY_DSN is set; without it everything below is a no-op so local dev and
// CI pay nothing. Metrics use prom-client and are served at /metrics.
// ============================================================================

/** @type {typeof import('@sentry/node') | null} */
let Sentry = null;
try {
    // Optional dependency: the app runs fully without it (CI, local dev).
    Sentry = require('@sentry/node');
} catch {
    // not installed — observability falls back to logs only
}

/** @type {typeof import('prom-client') | null} */
let client = null;
try {
    client = require('prom-client');
} catch {
    // not installed — /metrics renders an empty registry
}

const registry = client ? new client.Registry() : null;
const counters = {};
const histograms = {};

/**
 * Initialize Sentry. Call once, first thing in server.js / processor.js.
 */
/**
 * @param {{ serviceName: string }} opts
 */
function initObservability({ serviceName }) {
    if (!Sentry || !process.env.SENTRY_DSN) return;

    Sentry.init({
        dsn: process.env.SENTRY_DSN,
        environment: process.env.NODE_ENV || 'development',
        release: process.env.RELEASE || serviceName,
        tracesSampleRate: parseFloat(process.env.SENTRY_TRACES_SAMPLE_RATE || '0'),
        sendDefaultPii: false,
    });
}

/** Capture an exception without throwing when Sentry is absent. */
/**
 * @param {Error} err
 * @param {Record<string, unknown>} [context]
 */
function captureException(err, context = {}) {
    if (Sentry) {
        Sentry.captureException(err, { extra: context });
    }
}

/** Get-or-create a counter by name. */
/**
 * @param {string} name
 * @param {string} help
 * @returns {import('prom-client').Counter<string> | null}
 */
function counter(name, help) {
    if (!client) return null;
    if (!counters[name]) {
        counters[name] = new client.Counter({ name, help, registers: [registry] });
    }
    return counters[name];
}

/** Get-or-create a histogram by name (with default buckets). */
/**
 * @param {string} name
 * @param {string} help
 * @returns {import('prom-client').Histogram<string> | null}
 */
function histogram(name, help) {
    if (!client) return null;
    if (!histograms[name]) {
        histograms[name] = new client.Histogram({ name, help, registers: [registry] });
    }
    return histograms[name];
}

/** Increment a counter if the metrics registry exists. Never throws. */
/**
 * @param {string} name
 * @param {string} help
 * @param {Record<string, string>} [labels]
 */
function inc(name, help, labels = {}) {
    try {
        counter(name, help)?.inc(labels);
    } catch { /* metrics must never break the request */ }
}

/** Observe a duration in seconds if the histogram exists. Never throws. */
/**
 * @param {string} name
 * @param {string} help
 * @param {Record<string, string>} labels
 * @param {number} seconds
 */
function observe(name, help, labels, seconds) {
    try {
        histogram(name, help)?.observe(labels, seconds);
    } catch { /* metrics must never break the request */ }
}

/** Prometheus text exposition, or a placeholder when metrics are off. */
async function render() {
    if (!registry) return '# metrics disabled\n';
    return registry.metrics();
}

const contentType = client ? client.register.contentType : 'text/plain';

// ── App metrics (registered once; gauges set per scrape in routes/metrics) ──
if (client) {
    new client.Counter({
        name: 'sentinel_info', help: 'Build info',
        registers: [registry], labelNames: ['version'],
    });
    new client.Gauge({
        name: 'sentinel_queue_waiting', help: 'BullMQ waiting jobs',
        registers: [registry],
    });
    new client.Gauge({
        name: 'sentinel_queue_active', help: 'BullMQ active jobs',
        registers: [registry],
    });
    new client.Gauge({
        name: 'sentinel_worker_heartbeat_age_seconds', help: 'Worker heartbeat age',
        registers: [registry],
    });
    new client.Counter({
        name: 'sentinel_http_requests_total', help: 'HTTP requests',
        registers: [registry], labelNames: ['method', 'route', 'status'],
    });
    new client.Histogram({
        name: 'sentinel_http_request_duration_seconds', help: 'HTTP duration',
        registers: [registry], labelNames: ['method', 'route'],
        buckets: [0.05, 0.1, 0.3, 0.5, 1, 3, 5, 10],
    });
    new client.Counter({
        name: 'sentinel_alerts_total', help: 'Alert dispatch outcomes',
        registers: [registry], labelNames: ['channel', 'outcome'],
    });
    new client.Counter({
        name: 'sentinel_rate_limiter_fallback_total', help: 'Redis-down fallback activations',
        registers: [registry],
    });
}

module.exports = {
    initObservability, captureException, counter, histogram, inc, observe,
    render, contentType, get enabled() { return Boolean(client); },
    registry,
};
