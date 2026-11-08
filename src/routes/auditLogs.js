'use strict';

// ============================================================================
// Audit logs — the workspace's change history, owner/admin only
// ----------------------------------------------------------------------------
// Rows are written by the domains trigger (base_schema.sql) and the login
// lockout path (auth.js); this route is the read surface Sentry parity asks
// for: org admins see what happened, everyone else sees nothing. Queries are
// service-role with an explicit workspace filter — the RLS policy also allows
// member reads, but contact with the data stays owner/admin by design.
// ============================================================================

const express = require('express');
const { supabaseAdmin } = require('../config/supabase');
const { requireAuth, requireWorkspace, requireRole } = require('../middleware/auth');
const { rateLimiter } = require('../middleware/rateLimiter');
const { paginate } = require('../lib/validate');
const { logger } = require('../config/logger');

const log = logger.child({ component: 'audit-logs' });
const router = express.Router();

router.get('/', rateLimiter('standard'), requireAuth, requireWorkspace, requireRole('owner', 'admin'), async (req, res) => {
    try {
        const { page, limit, offset } = paginate(req, { defaultLimit: 50, maxLimit: 100 });
        const tableName = typeof req.query.table === 'string' && req.query.table.length <= 64
            ? req.query.table
            : null;

        let query = supabaseAdmin
            .from('audit_logs')
            .select('id, table_name, record_id, operation, old_data, new_data, changed_by, created_at', { count: 'exact' })
            .eq('workspace_id', req.workspace.id)
            .order('created_at', { ascending: false })
            .range(offset, offset + limit - 1);
        if (tableName) query = query.eq('table_name', tableName);

        const { data, error, count } = await query;
        if (error) throw error;

        // Actor emails resolve via the auth admin (profiles carries no email
        // column) — batched, bounded by the page size, never per-row N+1.
        const actorIds = [...new Set((data || []).map(r => r.changed_by).filter(Boolean))].slice(0, limit);
        const emailBy = {};
        await Promise.all(actorIds.map(async (uid) => {
            try {
                const { data: user } = await supabaseAdmin.auth.admin.getUserById(uid);
                if (user?.user?.email) emailBy[uid] = user.user.email;
            } catch { /* actor lookup is cosmetic */ }
        }));

        return res.status(200).json({
            logs: (data || []).map(r => ({
                id: r.id,
                table: r.table_name,
                operation: r.operation,
                recordId: r.record_id,
                changedAt: r.created_at,
                changedByEmail: emailBy[r.changed_by] || null,
                // new_data carries the event for pre-auth rows (login lockouts).
                event: r.new_data || null,
            })),
            pagination: { page, limit, total: count || 0 },
        });
    } catch (err) {
        log.error({ err }, 'Audit logs fetch failed');
        return res.status(500).json({ error: 'Internal Server Error' });
    }
});

module.exports = router;
