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

const Redis = require('ioredis');
const { redis } = require('../config/redis');
const { logger } = require('../config/logger');

const log = logger.child({ component: 'event-bus' });

const channelFor = (workspaceId) => `sentinel:events:ws_${workspaceId}`;

let subscriber = null;
const handlers = new Map(); // channel -> Set<fn>

function getSubscriber() {
    if (subscriber) return subscriber;

    subscriber = new Redis(process.env.REDIS_URL || 'redis://127.0.0.1:6379', {
        // Pub/sub: no commands with responses to retry; reconnect quietly.
        maxRetriesPerRequest: null,
        enableOfflineQueue: false,
        retryStrategy: (times) => Math.min(times * 500, 5000),
        lazyConnect: true,
    });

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

    subscriber.on('error', (err) => {
        log.error({ err }, 'Event bus subscriber error');
    });

    subscriber.connect().catch((err) => log.error({ err }, 'Event bus subscriber connect failed'));
    return subscriber;
}

/** Publish an event to a workspace's channel. Fire-and-forget, never throws. */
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
 * Subscribe to a workspace's events. Returns an unsubscribe function.
 * Multiple subscribers share one Redis connection.
 */
function subscribeWorkspaceEvents(workspaceId, onEvent) {
    const channel = channelFor(workspaceId);
    const sub = getSubscriber();

    if (!handlers.has(channel)) {
        handlers.set(channel, new Set());
        sub.subscribe(channel).catch((err) => log.error({ err, channel }, 'Subscribe failed'));
    }
    handlers.get(channel).add(onEvent);

    return () => {
        const set = handlers.get(channel);
        if (!set) return;
        set.delete(onEvent);
        if (set.size === 0) {
            handlers.delete(channel);
            sub.unsubscribe(channel).catch(() => {});
        }
    };
}

module.exports = { publishWorkspaceEvent, subscribeWorkspaceEvents, channelFor };
