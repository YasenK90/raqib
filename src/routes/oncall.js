'use strict';

// ============================================================================
// On-call schedule — GET/PUT (owner/admin to write)
// ----------------------------------------------------------------------------
// One schedule per workspace (v1). The member list is denormalized at save
// time (user_id + email + whatsapp_number from memberships + profiles) so the
// 3 AM rotation resolver never joins. Members are picked from the workspace's
// real memberships — a saved member who has since left the workspace is
// filtered out at resolve time by the dispatch-side workspace check... actually
// simpler: resolveOnCall only returns what was saved, and the personal sends
// carry the saved email. Leaving members are pruned on the next editor save.
// ============================================================================

const express = require('express');
const { supabaseAdmin } = require('../config/supabase');
const { requireAuth, requireWorkspace, requireRole } = require('../middleware/auth');
const { rateLimiter } = require('../middleware/rateLimiter');
const { logger } = require('../config/logger');
const { t } = require('../i18n');

const log = logger.child({ component: 'oncall' });
const router = express.Router();

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

router.use(requireAuth);
router.use(requireWorkspace);

// ── GET /api/oncall — the schedule + the eligible members ───────────────────
router.get('/', rateLimiter('standard'), async (req, res) => {
    try {
        const [{ data: schedule }, { data: members }, { data: profiles }] = await Promise.all([
            supabaseAdmin
                .from('oncall_schedules')
                .select('enabled, members, starts_at')
                .eq('workspace_id', req.workspace.id)
                .maybeSingle(),
            supabaseAdmin
                .from('memberships')
                .select('user_id, role')
                .eq('workspace_id', req.workspace.id),
            supabaseAdmin
                .from('profiles')
                .select('user_id, whatsapp_number')
                .in('user_id', (members || []).map(m => m.user_id)),
        ]);

        const profileByUser = Object.fromEntries((profiles || []).map(p => [p.user_id, p]));

        // Member emails from auth admin — parallel (was a sequential N+1).
        const memberList = await Promise.all((members || []).map(async (m) => {
            const { data: userData } = await supabaseAdmin.auth.admin.getUserById(m.user_id);
            return {
                user_id: m.user_id,
                role: m.role,
                email: userData?.user?.email || null,
                whatsapp_number: profileByUser[m.user_id]?.whatsapp_number || null,
            };
        }));

        return res.status(200).json({
            schedule: schedule || null,
            members: memberList,
        });
    } catch (err) {
        log.error({ err }, 'On-call fetch error');
        return res.status(500).json({
            error: 'OncallFetchFailed',
            message: t('errors.oncall.fetchFailed', req.locale)
        });
    }
});

// ── PUT /api/oncall — save (owner/admin) ────────────────────────────────────
const MAX_ONCALL_MEMBERS = 20;

router.put('/', rateLimiter('strict', 'oncall'), requireRole('owner', 'admin'), async (req, res) => {
    try {
        const { enabled, members, starts_at } = req.body || {};

        let normalizedMembers = null;
        if (members !== undefined) {
            if (!Array.isArray(members) || members.length > MAX_ONCALL_MEMBERS
                || members.some(m => !m?.user_id || !UUID_RE.test(m.user_id) || typeof m?.email !== 'string')) {
                return res.status(400).json({
                    error: 'InvalidMembers',
                    message: t('errors.oncall.invalidMembers', req.locale)
                });
            }
            // The roster's contact fields are DERIVED, never taken from the
            // request body: emails come from auth admin, WhatsApp numbers from
            // profiles. A forgeable roster would let an owner point alerts at
            // an arbitrary destination for a colleague's name.
            const { data: profiles } = await supabaseAdmin
                .from('profiles')
                .select('user_id, whatsapp_number')
                .in('user_id', members.map(m => m.user_id));
            const profileByUser = Object.fromEntries((profiles || []).map(p => [p.user_id, p]));

            // Members must actually belong to this workspace.
            const { data: memberships } = await supabaseAdmin
                .from('memberships')
                .select('user_id')
                .eq('workspace_id', req.workspace.id)
                .in('user_id', members.map(m => m.user_id));
            const memberIds = new Set((memberships || []).map(m => m.user_id));
            if (memberIds.size !== new Set(members.map(m => m.user_id)).size) {
                return res.status(400).json({
                    error: 'InvalidMembers',
                    message: t('errors.oncall.invalidMembers', req.locale)
                });
            }

            normalizedMembers = await Promise.all(members.map(async (m) => {
                const { data: userData } = await supabaseAdmin.auth.admin.getUserById(m.user_id);
                return {
                    user_id: m.user_id,
                    email: (userData?.user?.email || '').toLowerCase(),
                    whatsapp_number: profileByUser[m.user_id]?.whatsapp_number || null,
                };
            }));
            // A member whose email cannot be resolved would silently never be
            // paged — reject the save instead.
            if (normalizedMembers.some(m => !m.email)) {
                return res.status(400).json({
                    error: 'InvalidMembers',
                    message: t('errors.oncall.invalidMembers', req.locale)
                });
            }
        }

        const patch = { updated_at: new Date().toISOString() };
        if (enabled !== undefined) patch.enabled = Boolean(enabled);
        if (members !== undefined) patch.members = normalizedMembers;
        if (starts_at !== undefined) {
            const d = new Date(starts_at);
            if (Number.isNaN(d.getTime())) {
                return res.status(400).json({
                    error: 'InvalidStartsAt',
                    message: t('errors.oncall.invalidStartsAt', req.locale)
                });
            }
            patch.starts_at = d.toISOString();
        }

        const { data: schedule, error } = await supabaseAdmin
            .from('oncall_schedules')
            .upsert({ workspace_id: req.workspace.id, ...patch }, { onConflict: 'workspace_id' })
            .select('enabled, members, starts_at')
            .single();

        if (error) throw error;

        log.info({ workspaceId: req.workspace.id, enabled: schedule.enabled, members: (schedule.members || []).length }, 'On-call schedule saved');

        return res.status(200).json({ schedule });
    } catch (err) {
        log.error({ err }, 'On-call save error');
        return res.status(500).json({
            error: 'OncallSaveFailed',
            message: t('errors.oncall.saveFailed', req.locale)
        });
    }
});

module.exports = router;
