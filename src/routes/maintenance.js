'use strict';

// ============================================================================
// Maintenance windows
// ----------------------------------------------------------------------------
// Scheduled periods when an incident is still recorded but no alert goes out.
//
// A window is the operator saying "I am changing this on purpose", which is why
// the policy layer lets it outrank even a critical alert. That makes it a
// privileged setting: owner/admin only, matching baseline reset and the other
// controls that can make the product deliberately quiet.
// ============================================================================

const express = require('express');
const { supabaseAdmin } = require('../config/supabase');
const { requireAuth, requireWorkspace, requireRole } = require('../middleware/auth');
const { rateLimiter } = require('../middleware/rateLimiter');
const { isValidTimezone, TIME_RE } = require('../alerts/prefsValidation');
const { logger } = require('../config/logger');
const { t } = require('../i18n');

const log = logger.child({ component: 'maintenance' });
const router = express.Router();

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const RECURRENCES = ['once', 'daily', 'weekly'];

const SELECT = `
    id, domain_id, reason, recurrence,
    starts_at, ends_at, start_time, end_time, days_of_week,
    timezone, is_active, created_at, updated_at
`;

router.use(requireAuth);
router.use(requireWorkspace);
router.use(rateLimiter('standard'));

/**
 * Validate a window body. Mirrors the CHECK constraints in migration 7 rather
 * than relying on them: a 500 from a constraint violation tells the caller
 * nothing about which field was wrong.
 *
 * Returns `{problem}` rather than `{error}` so the prose cannot be mistaken for
 * the HTTP `error:` machine code — the API-surface policy test enforces that
 * distinction.
 */
function validateWindow(body, { partial = false } = {}) {
    const out = {};

    const recurrence = body.recurrence;
    if (recurrence !== undefined) {
        if (!RECURRENCES.includes(recurrence)) {
            return { problem: `recurrence must be one of ${RECURRENCES.join(', ')}` };
        }
        out.recurrence = recurrence;
    } else if (!partial) {
        out.recurrence = 'once';
    }

    const shape = out.recurrence || recurrence;

    if (shape === 'once') {
        if (body.starts_at === undefined || body.ends_at === undefined) {
            if (!partial) return { problem: 'A one-off window needs starts_at and ends_at' };
        } else {
            const start = new Date(body.starts_at);
            const end = new Date(body.ends_at);
            if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
                return { problem: 'starts_at and ends_at must be valid timestamps' };
            }
            if (end <= start) return { problem: 'ends_at must be after starts_at' };
            out.starts_at = start.toISOString();
            out.ends_at = end.toISOString();
            // Clear the recurring shape so a converted window cannot keep stale
            // fields that the CHECK constraint would then accept misleadingly.
            out.start_time = null;
            out.end_time = null;
            out.days_of_week = null;
        }
    }

    if (shape === 'daily' || shape === 'weekly') {
        if (body.start_time === undefined || body.end_time === undefined) {
            if (!partial) return { problem: 'A recurring window needs start_time and end_time' };
        } else {
            if (!TIME_RE.test(body.start_time) || !TIME_RE.test(body.end_time)) {
                return { problem: 'start_time and end_time must be HH:MM' };
            }
            if (body.start_time === body.end_time) {
                return { problem: 'start_time and end_time must differ' };
            }
            out.start_time = body.start_time;
            out.end_time = body.end_time;
            out.starts_at = null;
            out.ends_at = null;
        }

        if (shape === 'weekly') {
            const days = body.days_of_week;
            if (days === undefined) {
                if (!partial) return { problem: 'A weekly window needs days_of_week' };
            } else {
                if (!Array.isArray(days) || days.length === 0) {
                    return { problem: 'days_of_week must be a non-empty array' };
                }
                const parsed = days.map(Number);
                if (parsed.some(d => !Number.isInteger(d) || d < 1 || d > 7)) {
                    return { problem: 'days_of_week entries must be 1 (Monday) to 7 (Sunday)' };
                }
                out.days_of_week = [...new Set(parsed)].sort();
            }
        } else if (body.days_of_week !== undefined) {
            out.days_of_week = null;
        }
    }

    if (body.timezone !== undefined) {
        if (!isValidTimezone(body.timezone)) {
            return { problem: 'timezone is not a recognised IANA timezone' };
        }
        out.timezone = body.timezone;
    }

    if (body.reason !== undefined) {
        if (body.reason !== null && typeof body.reason !== 'string') {
            return { problem: 'reason must be a string or null' };
        }
        out.reason = body.reason ? body.reason.slice(0, 500) : null;
    }

    if (body.is_active !== undefined) {
        if (typeof body.is_active !== 'boolean') return { problem: 'is_active must be true or false' };
        out.is_active = body.is_active;
    }

    if (body.domain_id !== undefined) {
        if (body.domain_id !== null && !UUID_RE.test(body.domain_id)) {
            return { problem: 'domain_id must be a uuid or null' };
        }
        out.domain_id = body.domain_id;
    }

    return { value: out };
}

/** A domain named in a window must belong to the caller's workspace. */
async function domainInWorkspace(domainId, workspaceId) {
    if (!domainId) return true;
    const { data } = await supabaseAdmin
        .from('domains')
        .select('id')
        .eq('id', domainId)
        .eq('workspace_id', workspaceId)
        .maybeSingle();
    return !!data;
}

// ============================================================================
// GET /api/maintenance — list windows (any member)
// ============================================================================
router.get('/', async (req, res) => {
    try {
        const { data, error } = await supabaseAdmin
            .from('maintenance_windows')
            .select(SELECT)
            .eq('workspace_id', req.workspace.id)
            .order('created_at', { ascending: false });

        if (error) throw error;
        return res.status(200).json({ success: true, windows: data || [] });
    } catch (err) {
        log.error({ err }, 'List maintenance windows error');
        return res.status(500).json({
            error: 'MaintenanceFetchFailed',
            message: t('errors.maintenance.fetchFailed', req.locale)
        });
    }
});

// ============================================================================
// POST /api/maintenance — create a window (owner/admin)
// ============================================================================
router.post('/', requireRole('owner', 'admin'), async (req, res) => {
    const { problem: invalid, value } = validateWindow(req.body || {});

    if (invalid) {
        return res.status(400).json({ error: 'InvalidWindow', message: invalid });
    }

    try {
        if (!await domainInWorkspace(value.domain_id, req.workspace.id)) {
            return res.status(404).json({
                error: 'DomainNotFound',
                message: t('errors.domains.notFound', req.locale)
            });
        }

        const { data, error } = await supabaseAdmin
            .from('maintenance_windows')
            .insert({
                ...value,
                workspace_id: req.workspace.id,
                created_by: req.user.id
            })
            .select(SELECT)
            .single();

        if (error) throw error;

        log.info({ windowId: data.id, userId: req.user.id, recurrence: data.recurrence },
            'Maintenance window created');

        return res.status(201).json({ success: true, window: data });
    } catch (err) {
        log.error({ err }, 'Create maintenance window error');
        return res.status(500).json({
            error: 'MaintenanceCreateFailed',
            message: t('errors.maintenance.createFailed', req.locale)
        });
    }
});

// ============================================================================
// PATCH /api/maintenance/:id — update a window (owner/admin)
// ============================================================================
router.patch('/:id', requireRole('owner', 'admin'), async (req, res) => {
    const { id } = req.params;

    if (!UUID_RE.test(id)) {
        return res.status(400).json({
            error: 'InvalidWindowId',
            message: t('errors.maintenance.invalidId', req.locale)
        });
    }

    const { problem: invalid, value } = validateWindow(req.body || {}, { partial: true });

    if (invalid) {
        return res.status(400).json({ error: 'InvalidWindow', message: invalid });
    }

    if (Object.keys(value).length === 0) {
        return res.status(400).json({
            error: 'NoFieldsToUpdate',
            message: t('errors.maintenance.noFields', req.locale)
        });
    }

    try {
        if (value.domain_id !== undefined && !await domainInWorkspace(value.domain_id, req.workspace.id)) {
            return res.status(404).json({
                error: 'DomainNotFound',
                message: t('errors.domains.notFound', req.locale)
            });
        }

        const { data, error } = await supabaseAdmin
            .from('maintenance_windows')
            .update(value)
            .eq('id', id)
            .eq('workspace_id', req.workspace.id)
            .select(SELECT)
            .maybeSingle();

        if (error) throw error;
        if (!data) {
            return res.status(404).json({
                error: 'WindowNotFound',
                message: t('errors.maintenance.notFound', req.locale)
            });
        }

        log.info({ windowId: id, userId: req.user.id }, 'Maintenance window updated');
        return res.status(200).json({ success: true, window: data });
    } catch (err) {
        log.error({ err, windowId: id }, 'Update maintenance window error');
        return res.status(500).json({
            error: 'MaintenanceUpdateFailed',
            message: t('errors.maintenance.updateFailed', req.locale)
        });
    }
});

// ============================================================================
// DELETE /api/maintenance/:id — remove a window (owner/admin)
// ============================================================================
router.delete('/:id', requireRole('owner', 'admin'), async (req, res) => {
    const { id } = req.params;

    if (!UUID_RE.test(id)) {
        return res.status(400).json({
            error: 'InvalidWindowId',
            message: t('errors.maintenance.invalidId', req.locale)
        });
    }

    try {
        const { data, error } = await supabaseAdmin
            .from('maintenance_windows')
            .delete()
            .eq('id', id)
            .eq('workspace_id', req.workspace.id)
            .select('id')
            .maybeSingle();

        if (error) throw error;
        if (!data) {
            return res.status(404).json({
                error: 'WindowNotFound',
                message: t('errors.maintenance.notFound', req.locale)
            });
        }

        log.info({ windowId: id, userId: req.user.id }, 'Maintenance window deleted');
        return res.status(200).json({ success: true });
    } catch (err) {
        log.error({ err, windowId: id }, 'Delete maintenance window error');
        return res.status(500).json({
            error: 'MaintenanceDeleteFailed',
            message: t('errors.maintenance.deleteFailed', req.locale)
        });
    }
});

module.exports = router;
