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

// Non-generic: the lib's Registry is generic over content type and the union
// it infers here fights every `registers: [registry]` call below.
/** @type {import('prom-client').Registry | null} */
const registry = client ? /** @type {import('prom-client').Registry} */ (new client.Registry()) : null;
/** @type {Record<string, import('prom-client').Counter<string>>} */
const counters = {};
/** @type {Record<string, import('prom-client').Histogram<string>>} */
const histograms = {};

/**
 * @param {{ serviceName: string }} opts
 */
function initObservability({ serviceName }) {
    if (!Sentry || !process.env.SENTRY_DSN) return;

    // Cast: the installed @sentry/node typings lag the option set the code
    // passes; init accepts it at runtime.
    Sentry.init(/** @type {*} */ ({
        dsn: process.env.SENTRY_DSN,
        environment: process.env.NODE_ENV || 'development',
        release: process.env.RELEASE || serviceName,
        tracesSampleRate: parseFloat(process.env.SENTRY_TRACES_SAMPLE_RATE || '0'),
        sendDefaultPii: false,
    }));
}

/**
 * @param {Error} err
 * @param {Record<string, unknown>} [context]
 */
function captureException(err, context = {}) {
    if (Sentry) {
        Sentry.captureException(err, { extra: context });
    }
}

/**
 * @param {string} name
 * @param {string} help
 * @returns {import('prom-client').Counter<string> | null}
 */
function counter(name, help) {
    if (!client) return null;
    if (!counters[name]) {
        counters[name] = new client.Counter({ name, help, registers: [/** @type {*} */ (registry)] });
    }
    return counters[name];
}

/**
 * @param {string} name
 * @param {string} help
 * @returns {import('prom-client').Histogram<string> | null}
 */
function histogram(name, help) {
    if (!client) return null;
    if (!histograms[name]) {
        histograms[name] = new client.Histogram({ name, help, registers: [/** @type {*} */ (registry)] });
    }
    return histograms[name];
}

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

async function render() {
    if (!registry) return '# metrics disabled\n';
    return registry.metrics();
}

const contentType = client ? client.register.contentType : 'text/plain';

// ── App metrics (registered once; gauges set per scrape in routes/metrics) ──
if (client) {
    new client.Counter({
        name: 'sentinel_info', help: 'Build info',
        registers: [/** @type {*} */ (registry)], labelNames: ['version'],
    });
    new client.Gauge({
        name: 'sentinel_queue_waiting', help: 'BullMQ waiting jobs',
        registers: [/** @type {*} */ (registry)],
    });
    new client.Gauge({
        name: 'sentinel_queue_active', help: 'BullMQ active jobs',
        registers: [/** @type {*} */ (registry)],
    });
    new client.Gauge({
        name: 'sentinel_worker_heartbeat_age_seconds', help: 'Worker heartbeat age',
        registers: [/** @type {*} */ (registry)],
    });
    new client.Counter({
        name: 'sentinel_http_requests_total', help: 'HTTP requests',
        registers: [/** @type {*} */ (registry)], labelNames: ['method', 'route', 'status'],
    });
    new client.Histogram({
        name: 'sentinel_http_request_duration_seconds', help: 'HTTP duration',
        registers: [/** @type {*} */ (registry)], labelNames: ['method', 'route'],
        buckets: [0.05, 0.1, 0.3, 0.5, 1, 3, 5, 10],
    });
    new client.Counter({
        name: 'sentinel_alerts_total', help: 'Alert dispatch outcomes',
        registers: [/** @type {*} */ (registry)], labelNames: ['channel', 'outcome'],
    });
    new client.Counter({
        name: 'sentinel_rate_limiter_fallback_total', help: 'Redis-down fallback activations',
        registers: [/** @type {*} */ (registry)],
    });
    new client.Histogram({
        name: 'sentinel_probe_duration_seconds', help: 'Probe duration per check outcome',
        registers: [/** @type {*} */ (registry)], labelNames: ['region', 'outcome'],
        buckets: [0.1, 0.25, 0.5, 1, 2, 5, 10, 30, 60],
    });
    new client.Counter({
        name: 'sentinel_probe_results_total', help: 'Check outcomes',
        registers: [/** @type {*} */ (registry)], labelNames: ['region', 'outcome'],
    });
}

module.exports = {
    initObservability, captureException, counter, histogram, inc, observe,
    render, contentType, get enabled() { return Boolean(client); },
    registry,
};
