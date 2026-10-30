'use strict';

// ============================================================================
// Customer heartbeats — cron monitoring
// ----------------------------------------------------------------------------
// The customer's scheduled job pings /api/heartbeats/:token after every
// successful run. A worker sweep compares last_ping_at against
// period + grace: stale → a heartbeat_missed incident (auto-resolving, like
// the SSL pair); the next ping resolves it with a recovery notification.
//
// The ping endpoint is deliberately dumb and fast: one indexed hash lookup,
// one upsert, no auth session, no rate limiter beyond the shared stack — it
// runs inside customers' cron jobs and must never be the flaky part.
// ============================================================================

const crypto = require('crypto');
const express = require('express');
const { supabaseAdmin } = require('../config/supabase');
const { requireAuth, requireWorkspace, requireRole } = require('../middleware/auth');
const { rateLimiter } = require('../middleware/rateLimiter');
const { openOrUpdateIncident, resolveOpenIncident } = require('../worker/incidents');
const { notifyIncident } = require('../alerts/dispatch');
const { logger } = require('../config/logger');
const { t } = require('../i18n');

const log = logger.child({ component: 'heartbeats' });
const router = express.Router();

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function hashToken(raw) {
    return crypto.createHash('sha256').update(raw, 'utf8').digest('hex');
}

// ── CRUD (Settings, owner/admin) ────────────────────────────────────────────

router.use('/', requireAuth);
router.use('/', requireWorkspace);

router.get('/', rateLimiter('standard'), async (req, res) => {
    try {
        const { data, error } = await supabaseAdmin
            .from('heartbeats')
            .select('id, name, prefix, period_s, grace_s, last_ping_at, is_active, created_at')
            .eq('workspace_id', req.workspace.id)
            .order('created_at', { ascending: false });

        if (error) throw error;

        // Client-side derived status: no sweep needed to show "late" in the UI.
        const now = Date.now();
        const heartbeats = (data || []).map(h => {
            const deadline = h.last_ping_at
                ? new Date(h.last_ping_at).getTime() + (h.period_s + h.grace_s) * 1000
                : null;
            return { ...h, status: !h.is_active ? 'paused' : (deadline && now > deadline ? 'late' : 'healthy') };
        });

        return res.status(200).json({ heartbeats });
    } catch (err) {
        log.error({ err }, 'Heartbeat list error');
        return res.status(500).json({
            error: 'HeartbeatsFetchFailed',
            message: t('errors.heartbeats.fetchFailed', req.locale)
        });
    }
});

router.post('/', rateLimiter('strict', 'heartbeat-create'), requireRole('owner', 'admin'), async (req, res) => {
    try {
        const name = typeof req.body?.name === 'string' ? req.body.name.trim().slice(0, 80) : '';
        const period = parseInt(req.body?.period_s, 10) || 3600;
        const grace = parseInt(req.body?.grace_s, 10) || 600;

        if (!name) {
            return res.status(400).json({
                error: 'NameRequired',
                message: t('errors.heartbeats.nameRequired', req.locale)
            });
        }
        if (period < 60 || period > 604800 || grace < 0 || grace > 86400) {
            return res.status(400).json({
                error: 'InvalidPeriod',
                message: t('errors.heartbeats.invalidPeriod', req.locale)
            });
        }

        const raw = `hb_${crypto.randomBytes(24).toString('hex')}`;

        const { data, error } = await supabaseAdmin
            .from('heartbeats')
            .insert({
                workspace_id: req.workspace.id,
                name,
                token_hash: hashToken(raw),
                prefix: raw.slice(0, 11),
                period_s: period,
                grace_s: grace,
            })
            .select('id, name, prefix, period_s, grace_s, created_at')
            .single();

        if (error) throw error;

        log.info({ workspaceId: req.workspace.id, heartbeatId: data.id }, 'Heartbeat created');

        // Raw token shown exactly once — the invitation/API-key pattern.
        return res.status(201).json({ heartbeat: data, pingUrl: `/api/heartbeats/${raw}` });
    } catch (err) {
        log.error({ err }, 'Heartbeat create error');
        return res.status(500).json({
            error: 'HeartbeatCreateFailed',
            message: t('errors.heartbeats.createFailed', req.locale)
        });
    }
});

router.patch('/:id', rateLimiter('standard'), requireRole('owner', 'admin'), async (req, res) => {
    try {
        const { id } = req.params;
        if (!UUID_RE.test(id)) {
            return res.status(404).json({ error: 'HeartbeatNotFound', message: t('errors.heartbeats.notFound', req.locale) });
        }

        const patch = {};
        if (req.body?.name !== undefined) patch.name = String(req.body.name).trim().slice(0, 80);
        if (req.body?.is_active !== undefined) patch.is_active = Boolean(req.body.is_active);
        if (req.body?.period_s !== undefined) {
            const p = parseInt(req.body.period_s, 10);
            if (p < 60 || p > 604800) {
                return res.status(400).json({ error: 'InvalidPeriod', message: t('errors.heartbeats.invalidPeriod', req.locale) });
            }
            patch.period_s = p;
        }
        if (req.body?.grace_s !== undefined) {
            const g = parseInt(req.body.grace_s, 10);
            if (g < 0 || g > 86400) {
                return res.status(400).json({ error: 'InvalidPeriod', message: t('errors.heartbeats.invalidPeriod', req.locale) });
            }
            patch.grace_s = g;
        }

        const { data, error } = await supabaseAdmin
            .from('heartbeats')
            .update(patch)
            .eq('id', id)
            .eq('workspace_id', req.workspace.id)
            .select('id, name, prefix, period_s, grace_s, last_ping_at, is_active')
            .maybeSingle();

        if (error) throw error;
        if (!data) {
            return res.status(404).json({ error: 'HeartbeatNotFound', message: t('errors.heartbeats.notFound', req.locale) });
        }

        return res.status(200).json({ heartbeat: data });
    } catch (err) {
        log.error({ err }, 'Heartbeat update error');
        return res.status(500).json({
            error: 'HeartbeatUpdateFailed',
            message: t('errors.heartbeats.updateFailed', req.locale)
        });
    }
});

router.delete('/:id', rateLimiter('standard'), requireRole('owner', 'admin'), async (req, res) => {
    try {
        const { id } = req.params;
        if (!UUID_RE.test(id)) {
            return res.status(404).json({ error: 'HeartbeatNotFound', message: t('errors.heartbeats.notFound', req.locale) });
        }

        const { data, error } = await supabaseAdmin
            .from('heartbeats')
            .delete()
            .eq('id', id)
            .eq('workspace_id', req.workspace.id)
            .select('id')
            .maybeSingle();

        if (error) throw error;
        if (!data) {
            return res.status(404).json({ error: 'HeartbeatNotFound', message: t('errors.heartbeats.notFound', req.locale) });
        }

        return res.status(200).json({ success: true });
    } catch (err) {
        log.error({ err }, 'Heartbeat delete error');
        return res.status(500).json({
            error: 'HeartbeatDeleteFailed',
            message: t('errors.heartbeats.deleteFailed', req.locale)
        });
    }
});

module.exports = { router, hashToken };
