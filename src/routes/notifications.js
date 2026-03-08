'use strict';

const express = require('express');
const { supabaseAdmin } = require('../config/supabase');
const { requireAuth } = require('../middleware/auth');
const { rateLimiter } = require('../middleware/rateLimiter');
const { logger } = require('../config/logger');

const log = logger.child({ component: 'notifications' });
const router = express.Router();

router.use(requireAuth);
router.use(rateLimiter('standard'));

// ============================================================================
// GET /api/notifications — Recent incidents + unread count for active workspace
// ============================================================================
router.get('/', async (req, res) => {
    try {
        const workspaceId = req.headers['x-workspace-id'];
        if (!workspaceId) {
            return res.status(400).json({ error: 'X-Workspace-Id header is required.' });
        }

        // Get user's membership (includes notification_read_at)
        const { data: membership, error: memberErr } = await supabaseAdmin
            .from('memberships')
            .select('id, notification_read_at')
            .eq('workspace_id', workspaceId)
            .eq('user_id', req.user.id)
            .single();

        if (memberErr || !membership) {
            return res.status(403).json({ error: 'Not a member of this workspace.' });
        }

        // Fetch 20 most recent incidents for this workspace (RLS-scoped)
        const { data: notifications, error: fetchErr } = await req.userClient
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

        if (fetchErr) throw fetchErr;

        // Calculate unread count
        const readAt = membership.notification_read_at;
        const unread_count = readAt
            ? (notifications || []).filter(n => new Date(n.created_at) > new Date(readAt)).length
            : (notifications || []).length;

        return res.status(200).json({
            success: true,
            notifications: notifications || [],
            unread_count,
        });
    } catch (err) {
        log.error({ err }, 'Fetch notifications error');
        return res.status(500).json({ error: 'Failed to fetch notifications.' });
    }
});

// ============================================================================
// PUT /api/notifications/read — Mark all notifications as read
// ============================================================================
router.put('/read', async (req, res) => {
    try {
        const workspaceId = req.headers['x-workspace-id'];
        if (!workspaceId) {
            return res.status(400).json({ error: 'X-Workspace-Id header is required.' });
        }

        const { error } = await supabaseAdmin
            .from('memberships')
            .update({ notification_read_at: new Date().toISOString() })
            .eq('workspace_id', workspaceId)
            .eq('user_id', req.user.id);

        if (error) throw error;

        return res.status(200).json({ success: true });
    } catch (err) {
        log.error({ err }, 'Mark read error');
        return res.status(500).json({ error: 'Failed to mark notifications as read.' });
    }
});

module.exports = router;
