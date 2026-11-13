'use strict';

// ============================================================================
// API-key management — create, list, revoke (owner/admin)
// ----------------------------------------------------------------------------
// The raw key is returned exactly once, at creation; the stored record carries
// only sha256(key) and a display prefix (migration 17). Revocation is a
// delete: the hash row goes away and the next call 401s.
// ============================================================================

const express = require('express');
const crypto = require('crypto');
const { supabaseAdmin } = require('../config/supabase');
const { requireAuth, requireWorkspace, requireRole } = require('../middleware/auth');
const { rateLimiter } = require('../middleware/rateLimiter');
const { logger } = require('../config/logger');
const { t } = require('../i18n');

const log = logger.child({ component: 'api-keys' });
const router = express.Router();

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

router.use(requireAuth);
router.use(requireWorkspace);
router.use(requireRole('owner', 'admin'));

// ── GET /api/keys — list (prefix only; hashes never leave) ──────────────────
router.get('/', rateLimiter('standard'), async (req, res) => {
    try {
        const { data, error } = await supabaseAdmin
            .from('api_keys')
            .select('id, name, prefix, last_used_at, created_at')
            .eq('workspace_id', req.workspace.id)
            .order('created_at', { ascending: false });

        if (error) throw error;

        return res.status(200).json({ keys: data || [] });
    } catch (err) {
        log.error({ err }, 'API keys list error');
        return res.status(500).json({
            error: 'ApiKeysFetchFailed',
            message: t('errors.apiKeys.fetchFailed', req.locale)
        });
    }
});

// ── POST /api/keys — create; raw key shown once ─────────────────────────────
router.post('/', rateLimiter('strict', 'api-key-create'), async (req, res) => {
    try {
        const name = typeof req.body?.name === 'string' ? req.body.name.trim().slice(0, 80) : '';

        if (!name) {
            return res.status(400).json({
                error: 'NameRequired',
                message: t('errors.apiKeys.nameRequired', req.locale)
            });
        }

        const raw = `sk_live_${crypto.randomBytes(32).toString('hex')}`;
        const prefix = raw.slice(0, 16);

        const { data, error } = await supabaseAdmin
            .from('api_keys')
            .insert({
                workspace_id: req.workspace.id,
                name,
                key_hash: crypto.createHash('sha256').update(raw, 'utf8').digest('hex'),
                prefix,
                created_by: req.user.id,
            })
            .select('id, name, prefix, created_at')
            .single();

        if (error) throw error;

        log.info({ workspaceId: req.workspace.id, keyId: data.id }, 'API key created');

        // The one time the raw key leaves: this response, never the database.
        return res.status(201).json({ key: { ...data }, rawKey: raw });
    } catch (err) {
        log.error({ err }, 'API key create error');
        return res.status(500).json({
            error: 'ApiKeyCreateFailed',
            message: t('errors.apiKeys.createFailed', req.locale)
        });
    }
});

// ── DELETE /api/keys/:id — revoke ───────────────────────────────────────────
router.delete('/:id', rateLimiter('standard'), async (req, res) => {
    try {
        const { id } = req.params;
        if (!UUID_RE.test(id)) {
            return res.status(404).json({
                error: 'ApiKeyNotFound',
                message: t('errors.apiKeys.notFound', req.locale)
            });
        }

        const { data, error } = await supabaseAdmin
            .from('api_keys')
            .delete()
            .eq('id', id)
            .eq('workspace_id', req.workspace.id)
            .select('id')
            .maybeSingle();

        if (error) throw error;

        if (!data) {
            return res.status(404).json({
                error: 'ApiKeyNotFound',
                message: t('errors.apiKeys.notFound', req.locale)
            });
        }

        log.info({ workspaceId: req.workspace.id, keyId: id }, 'API key revoked');
        return res.status(200).json({ success: true });
    } catch (err) {
        log.error({ err }, 'API key revoke error');
        return res.status(500).json({
            error: 'ApiKeyRevokeFailed',
            message: t('errors.apiKeys.revokeFailed', req.locale)
        });
    }
});

module.exports = router;
