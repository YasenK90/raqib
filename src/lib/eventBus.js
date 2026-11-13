'use strict';

// ============================================================================
// Workspace event bus — Redis pub/sub between the worker and the API
// ----------------------------------------------------------------------------
// The worker creates/resolves incidents; the API streams them to connected
// dashboards (SSE). Processes are separate, so Redis pub/sub carries the
// events: worker publishes to `sentinel:events:ws_{workspaceId}`, the API
// subscribes on behalf of connected clients.
//
// Two connections by necessity: an ioredis connection in subscriber mode
// cannot publish. Publishing reuses the config/redis singleton; subscribing
// creates a dedicated connection lazily per process and reuses it across
// subscribers (one connection fans out to many callbacks).
// ============================================================================

// ioredis is `export =`-shaped: assert the module value to its class
// constructor so `new Redis(...)` types as a Redis instance.
const Redis = /** @type {typeof import('ioredis').Redis} */ (/** @type {*} */ (require('ioredis')));
// config/redis exports the ioredis instance directly — destructuring here
// would read a nonexistent .redis property off the instance and every event
// publish would die silently in the catch below.
const redis = /** @type {import('ioredis').Redis} */ (require('../config/redis'));
const { logger } = require('../config/logger');

const log = logger.child({ component: 'event-bus' });

/**
 * @param {string} workspaceId
 * @returns {string} the Redis pub/sub channel carrying the workspace's events
 */
const channelFor = (workspaceId) => `sentinel:events:ws_${workspaceId}`;

/** @type {import('ioredis').Redis|null} */
let subscriber = null;
const handlers = new Map(); // channel -> Set<fn>

function getSubscriber() {
    if (subscriber) return subscriber;

    subscriber = new Redis(process.env.REDIS_URL || 'redis://127.0.0.1:6379', {
        // Pub/sub: no commands with responses to retry; reconnect quietly.
        maxRetriesPerRequest: null,
        enableOfflineQueue: false,
        /** @param {number} times */ retryStrategy: (times) => Math.min(times * 500, 5000),
        lazyConnect: true,
    });

    /** @param {string} channel @param {string} raw */
    subscriber.on('message', (channel, raw) => {
        const set = handlers.get(channel);
        if (!set) return;
        let event;
        try {
            event = JSON.parse(raw);
        } catch {
            log.warn({ channel }, 'Dropped malformed event payload');
            return;
        }
        for (const fn of set) {
            try {
                fn(event);
            } catch (err) {
                log.error({ err, channel }, 'Event handler threw');
            }
        }
    });

    subscriber.on('error', /** @param {Error} err */ (err) => {
        log.error({ err }, 'Event bus subscriber error');
    });

    subscriber.connect().catch(/** @param {Error} err */ (err) => log.error({ err }, 'Event bus subscriber connect failed'));
    return subscriber;
}

/**
 * Publish an event to a workspace's channel. Fire-and-forget, never throws.
 *
 * @param {string} workspaceId
 * @param {Object} event — JSON-serializable payload (see routes/events.js)
 * @returns {void}
 */
function publishWorkspaceEvent(workspaceId, event) {
    try {
        redis.publish(channelFor(workspaceId), JSON.stringify(event)).catch((err) => {
            log.warn({ err, workspaceId }, 'Event publish failed');
        });
    } catch (err) {
        log.warn({ err, workspaceId }, 'Event publish threw');
    }
}

/**
 * Subscribe to a workspace's events. Multiple subscribers share one Redis
 * connection.
 *
 * @param {string} workspaceId
 * @param {(event: Object) => void} onEvent — invoked per published event;
 *   throwing inside it is logged, never propagated
 * @returns {() => void} unsubscribe
 */
function subscribeWorkspaceEvents(workspaceId, onEvent) {
    const channel = channelFor(workspaceId);
    const sub = getSubscriber();

    if (!handlers.has(channel)) {
        handlers.set(channel, new Set());
        sub.subscribe(channel).catch(/** @param {Error} err */ (err) => log.error({ err, channel }, 'Subscribe failed'));
    }
    handlers.get(channel).add(onEvent);

    return () => {
        const set = handlers.get(channel);
        if (!set) return;
        set.delete(onEvent);
        if (set.size === 0) {
            handlers.delete(channel);
            sub.unsubscribe(channel).catch(/** @param {Error} err */ (err) => log.warn({ err, channel }, 'Unsubscribe failed'));
        }
    };
}

module.exports = { publishWorkspaceEvent, subscribeWorkspaceEvents, channelFor };
