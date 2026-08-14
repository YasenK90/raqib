'use strict';

const redis = require('../config/redis');
const { logger } = require('../config/logger');

const log = logger.child({ component: 'heartbeat' });

// WHY THIS EXISTS
// The worker is a BullMQ consumer with no HTTP server, so its Docker healthcheck
// was `pgrep -f processor.js` — which proves a process exists, not that it is
// doing anything. A worker wedged on a hung Puppeteer page or a dropped Redis
// connection keeps its PID and passes pgrep forever while monitoring silently
// stops. For a product whose entire value is noticing when something breaks,
// that is the worst possible failure mode: the UI looks healthy and no checks
// run.
//
// So the worker publishes liveness to Redis and the API exposes it. The key
// carries a TTL of several intervals, which means a dead worker's key expires on
// its own — absence is the signal, and nothing has to clean up after a crash.

const HEARTBEAT_KEY = 'sentinel:worker:heartbeat';
const CYCLE_KEY = 'sentinel:worker:last_cycle';

const INTERVAL_MS = parseInt(process.env.WORKER_HEARTBEAT_INTERVAL_MS, 10) || 30000;
// Tolerate two missed writes before calling it dead: a single slow write during
// a Redis blip should not page anyone.
const TTL_SECONDS = Math.ceil((INTERVAL_MS * 3) / 1000);
const STALE_AFTER_MS = INTERVAL_MS * 3;

// How long a caller will wait for the Redis socket to become ready before giving
// up. Only matters for short-lived processes — inside the API the shared client is
// already connected and this resolves immediately. Kept well under the container
// healthcheck's own timeout so the check reports rather than being killed.
const READY_TIMEOUT_MS = parseInt(process.env.WORKER_HEARTBEAT_READY_TIMEOUT_MS, 10) || 2000;

/**
 * Resolve once the shared Redis client can accept commands.
 *
 * config/redis.js sets `enableOfflineQueue: false`, so a command issued before
 * the socket is ready rejects instantly with "Stream isn't writeable" rather than
 * waiting. A one-shot process — notably the worker container's healthcheck, which
 * requires this module and reads immediately — would therefore always see a
 * connection error and report the worker dead no matter its real state. That is
 * monitoring that is worse than none, so wait for readiness explicitly.
 */
function waitForReady(timeoutMs = READY_TIMEOUT_MS) {
    if (redis.status === 'ready') return Promise.resolve(true);

    return new Promise((resolve) => {
        let settled = false;
        const done = (value) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            redis.removeListener('ready', onReady);
            resolve(value);
        };
        const onReady = () => done(true);
        const timer = setTimeout(() => done(false), timeoutMs);
        if (typeof timer.unref === 'function') timer.unref();
        redis.once('ready', onReady);
    });
}

/**
 * Write one heartbeat. Never throws — a monitoring failure must not be able to
 * take down the thing it monitors.
 */
async function beat() {
    try {
        await waitForReady();
        await redis.set(HEARTBEAT_KEY, String(Date.now()), 'EX', TTL_SECONDS);
        return true;
    } catch (err) {
        log.warn({ err }, 'Heartbeat write failed');
        return false;
    }
}

/**
 * Record the outcome of a scheduling cycle, so /health can distinguish "worker
 * process is alive" from "worker is actually enqueueing work". A worker whose
 * Supabase credentials broke would keep beating while every cycle failed.
 */
async function recordCycle({ total = 0, due = 0, enqueued = 0, ok = true } = {}) {
    try {
        await waitForReady();
        await redis.set(
            CYCLE_KEY,
            JSON.stringify({ at: Date.now(), total, due, enqueued, ok }),
            'EX',
            86400
        );
    } catch (err) {
        log.warn({ err }, 'Cycle record failed');
    }
}

/**
 * Start beating on an interval. Returns a stop function.
 * The timer is unref'd so it can never be the reason the process stays alive.
 */
function startHeartbeat() {
    // beat() now waits for readiness itself, so the first write no longer races
    // the connection.
    beat();

    const timer = setInterval(beat, INTERVAL_MS);
    if (typeof timer.unref === 'function') timer.unref();
    log.info({ intervalMs: INTERVAL_MS, ttlSeconds: TTL_SECONDS }, 'Worker heartbeat started');

    return () => clearInterval(timer);
}

/**
 * Read worker liveness. Safe to call from the API process.
 * `alive` is false both when the key is missing (expired or never written) and
 * when Redis itself is unreachable — from the caller's perspective those are
 * the same thing: worker health cannot be confirmed.
 */
async function readStatus() {
    try {
        const ready = await waitForReady();
        if (!ready) {
            return { alive: false, error: 'redis_unreachable', reason: 'connection not ready' };
        }

        const [raw, cycleRaw] = await Promise.all([
            redis.get(HEARTBEAT_KEY),
            redis.get(CYCLE_KEY),
        ]);

        const lastBeatAt = raw ? Number(raw) : null;
        const ageMs = lastBeatAt ? Date.now() - lastBeatAt : null;

        let lastCycle = null;
        if (cycleRaw) {
            try {
                lastCycle = JSON.parse(cycleRaw);
            } catch {
                // A malformed value is not worth failing the health check over.
                lastCycle = null;
            }
        }

        return {
            alive: ageMs !== null && ageMs < STALE_AFTER_MS,
            lastBeatAt: lastBeatAt ? new Date(lastBeatAt).toISOString() : null,
            ageMs,
            staleAfterMs: STALE_AFTER_MS,
            lastCycle: lastCycle
                ? { ...lastCycle, at: new Date(lastCycle.at).toISOString() }
                : null,
        };
    } catch (err) {
        return { alive: false, error: 'redis_unreachable', reason: err.message };
    }
}

module.exports = {
    startHeartbeat,
    beat,
    recordCycle,
    readStatus,
    HEARTBEAT_KEY,
    CYCLE_KEY,
    STALE_AFTER_MS,
};
