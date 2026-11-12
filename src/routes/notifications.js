'use strict';

const express = require('express');
const { supabaseAdmin } = require('../config/supabase');
const { requireAuth, requireWorkspace } = require('../middleware/auth');
const { rateLimiter } = require('../middleware/rateLimiter');
const { logger } = require('../config/logger');
const { t } = require('../i18n');

const log = logger.child({ component: 'notifications' });
const router = express.Router();

router.use(requireAuth);
router.use(requireWorkspace);
router.use(rateLimiter('standard'));

// ============================================================================
// GET /api/notifications — Recent incidents + unread count for active workspace
// ============================================================================
router.get('/', async (req, res) => {
    try {
        const workspaceId = req.workspace.id;

        // Get user's membership (includes notification_read_at)
        const readAt = req.membership.notification_read_at || null;

        // The list is a window (20 most recent); the unread count is a real
        // head-count over everything past the read watermark. Counting within
        // the window alone capped the badge at 20 no matter how many were
        // actually unread.
        const listQuery = req.userClient
            .from('incident_logs')
            .select(`
                id,
                domain_id,
                type,
                severity,
                details,
                created_at,
                domain:domains ( id, url )
            `)
            .eq('workspace_id', workspaceId)
            .order('created_at', { ascending: false })
            .limit(20);

        // Per-item read marks (migration 34): the list query post-filters with
        // NOT EXISTS in app code — PostgREST has no not.exists on joins — so
        // fetch this user's read ids for the window alongside the incidents.
        const readIdsQuery = req.userClient
            .from('notification_reads')
            .select('incident_id');

        const unreadQuery = req.userClient
            .from('incident_logs')
            .select('id', { count: 'exact', head: true })
            .eq('workspace_id', workspaceId);

        const [{ data: notifications, error: fetchErr }, { data: readRows, error: readErr }, { count: unreadCount, error: unreadErr }] =
            await Promise.all([
                listQuery,
                readIdsQuery,
                readAt ? unreadQuery.gt('created_at', readAt) : unreadQuery
            ]);

        if (fetchErr) throw fetchErr;
        if (readErr) throw readErr;
        if (unreadErr) throw unreadErr;

        // Read ids exist as rows; the explicit NOT-EXISTS form is how the
        // unread count query would phrase it — the in-app filter matches.
        const readSet = new Set((readRows || []).map(r => r.incident_id));
        const notificationsWithRead = (notifications || []).map(n => ({
            ...n,
            read: readSet.has(n.id) || (readAt ? new Date(n.created_at) <= new Date(readAt) : false),
        }));

        return res.status(200).json({
            success: true,
            notifications: notificationsWithRead,
            unread_count: unreadCount || 0,
        });
    } catch (err) {
        log.error({ err }, 'Fetch notifications error');
        return res.status(500).json({
            error: 'NotificationsFetchFailed',
            message: t('errors.notifications.fetchFailed', req.locale)
        });
    }
});

// ============================================================================
// PUT /api/notifications/read — Mark all notifications as read
// ============================================================================
router.put('/read', async (req, res) => {
    try {
        const incidentId = req.body?.id;
        if (incidentId !== undefined && incidentId !== null) {
            // Per-item mark (migration 34): insert-or-ignore — re-marking is
            // idempotent, and an incident from another workspace fails the FK
            // guard only if it doesn't exist; ownership is checked below.
            const { data: owned } = await req.userClient
                .from('incident_logs')
                .select('id')
                .eq('id', incidentId)
                .eq('workspace_id', req.workspace.id)
                .maybeSingle();
            if (!owned) {
                return res.status(404).json({
                    error: 'NotFound',
                    message: t('errors.notifications.notFound', req.locale)
                });
            }
            const { error: readErr } = await supabaseAdmin
                .from('notification_reads')
                .upsert({ user_id: req.user.id, incident_id: incidentId, read_at: new Date().toISOString() });
            if (readErr) throw readErr;
            return res.status(200).json({ success: true });
        }

        // Mark-all: the watermark stays the fast path (one row, no fan-out).
        const { error } = await supabaseAdmin
            .from('memberships')
            .update({ notification_read_at: new Date().toISOString() })
            .eq('workspace_id', req.workspace.id)
            .eq('user_id', req.user.id);

        if (error) throw error;

        return res.status(200).json({ success: true });
    } catch (err) {
        log.error({ err }, 'Mark read error');
        return res.status(500).json({
            error: 'NotificationsMarkReadFailed',
            message: t('errors.notifications.markReadFailed', req.locale)
        });
    }
});

module.exports = router;
