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

        const unreadQuery = req.userClient
            .from('incident_logs')
            .select('id', { count: 'exact', head: true })
            .eq('workspace_id', workspaceId);

        const [{ data: notifications, error: fetchErr }, { count: unreadCount, error: unreadErr }] =
            await Promise.all([
                listQuery,
                readAt ? unreadQuery.gt('created_at', readAt) : unreadQuery
            ]);

        if (fetchErr) throw fetchErr;
        if (unreadErr) throw unreadErr;

        return res.status(200).json({
            success: true,
            notifications: notifications || [],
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
