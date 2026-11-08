'use strict';

// ============================================================================
// SSE incident stream — live dashboard updates
// ----------------------------------------------------------------------------
// GET /api/events/stream?domainId=… streams incident events for every
// workspace the user belongs to (optionally narrowed to one domain).
//
// Transport note: browsers' EventSource cannot send Authorization headers, so
// the frontend consumes this with fetch + ReadableStream, which can. The wire
// format is standard SSE (`data: …\\n\\n`) either way. A comment ping every
// 25s keeps proxies from eating the connection.
// ============================================================================

const express = require('express');
const { requireAuth } = require('../middleware/auth');
const { t } = require('../i18n');
const { supabaseAdmin } = require('../config/supabase');
const { subscribeWorkspaceEvents } = require('../lib/eventBus');
const { logger } = require('../config/logger');

const log = logger.child({ component: 'sse' });
const router = express.Router();

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Pure: does an event pass the stream's filters? (tested) */
function matchesFilters(event, { domainId } = {}) {
    if (!event || event.kind !== 'incident') return false;
    if (domainId && event.domainId !== domainId) return false;
    return true;
}

/** Pure: one SSE frame. (tested) */
function toSseFrame(event) {
    return `event: incident\\ndata: ${JSON.stringify(event)}\\n\\n`;
}

// Concurrent-stream cap per user: each connection subscribes Redis per
// workspace plus a 25s ping interval — unbounded connections are a resource
// amplifier. 5 covers app tabs + DomainDetail views comfortably.
const MAX_STREAMS_PER_USER = 5;
const activeStreams = new Map(); // userId -> count

router.get('/events/stream', requireAuth, async (req, res) => {
    const userStreams = (activeStreams.get(req.user.id) || 0);
    if (userStreams >= MAX_STREAMS_PER_USER) {
        return res.status(429).json({ error: 'TooManyStreams', message: t('errors.events.tooManyStreams', req.locale) });
    }
    activeStreams.set(req.user.id, userStreams + 1);

    try {
        const { data: memberships } = await supabaseAdmin
            .from('memberships')
            .select('workspace_id')
            .eq('user_id', req.user.id);

        const workspaceIds = (memberships || []).map(m => m.workspace_id);
        if (workspaceIds.length === 0) {
            return res.status(200).json({ events: [] });
        }

        const domainId = req.query.domainId && UUID_RE.test(req.query.domainId)
            ? req.query.domainId
            : null;

        res.writeHead(200, {
            'Content-Type': 'text/event-stream',
            'Cache-Control': 'no-cache, no-transform',
            Connection: 'keep-alive',
            'X-Accel-Buffering': 'no',
        });
        res.write(': connected\\n\\n');

        const unsubscribes = workspaceIds.map(wsId =>
            subscribeWorkspaceEvents(wsId, (event) => {
                if (!matchesFilters(event, { domainId })) return;
                try {
                    res.write(toSseFrame(event));
                } catch {
                    // Response already gone; cleanup runs on 'close'.
                }
            })
        );

        const ping = setInterval(() => {
            try { res.write(': ping\\n\\n'); } catch { /* closed */ }
        }, 25000);

        let cleanedUp = false;
        const cleanup = () => {
            if (cleanedUp) return;
            cleanedUp = true;
            activeStreams.set(req.user.id, Math.max(0, (activeStreams.get(req.user.id) || 1) - 1));
            clearInterval(ping);
            unsubscribes.forEach(fn => fn());
        };
        req.on('close', cleanup);
        res.on('close', cleanup);
    } catch (err) {
        activeStreams.set(req.user.id, Math.max(0, (activeStreams.get(req.user.id) || 1) - 1));
        log.error({ err }, 'SSE stream error');
        if (!res.headersSent) {
            return res.status(500).json({ error: 'Internal Server Error' });
        }
        res.end();
    }
});

module.exports = router;
module.exports._internal = { matchesFilters, toSseFrame };
