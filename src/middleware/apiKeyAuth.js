'use strict';

// ============================================================================
// API-key authentication — the public API's credential gate
// ----------------------------------------------------------------------------
// Authorization: Bearer sk_live_<64 hex>. The lookup is by sha256(key) — no
// plaintext key is stored (migration 09's pattern) and no timing-sensitive
// comparison happens in application code: a wrong key hashes to a value with
// no row. On success the request carries the key's workspace, exactly like
// requireWorkspace stamps it for session routes, so the v1 handlers stay
// written against the same shape.
// ============================================================================

const crypto = require('crypto');
const { supabaseAdmin } = require('../config/supabase');
const { rateLimiter } = require('./rateLimiter');
const { t } = require('../i18n');

function hashKey(raw) {
    return crypto.createHash('sha256').update(raw, 'utf8').digest('hex');
}

/**
 * Authenticate a workspace API key and stamp req.workspace.
 */
async function apiKeyAuth(req, res, next) {
    try {
        const header = req.headers.authorization || '';
        const raw = header.startsWith('Bearer ') ? header.slice(7) : '';

        if (!raw.startsWith('sk_live_') || raw.length < 20) {
            return res.status(401).json({
                error: 'Unauthorized',
                message: t('errors.apiKeys.headerRequired', req.locale)
            });
        }

        const { data: keyRow, error } = await supabaseAdmin
            .from('api_keys')
            .select('id, workspace_id, prefix, workspace:workspaces(id, name, locale, plan_tier, subscription_status)')
            .eq('key_hash', hashKey(raw))
            .maybeSingle();

        if (error) throw error;

        if (!keyRow) {
            return res.status(401).json({
                error: 'Unauthorized',
                message: t('errors.apiKeys.invalid', req.locale)
            });
        }

        const ws = keyRow.workspace;
        if (!ws || !['active', 'trialing'].includes(ws.subscription_status)) {
            return res.status(403).json({
                error: 'SubscriptionInactive',
                message: t('errors.apiKeys.subscriptionInactive', req.locale)
            });
        }

        req.workspace = {
            id: ws.id,
            name: ws.name,
            locale: ws.locale,
            plan_tier: ws.plan_tier,
            subscription_status: ws.subscription_status,
        };
        req.apiKey = { id: keyRow.id, prefix: keyRow.prefix };

        // Fire-and-forget: usage telemetry must not add latency to the call.
        supabaseAdmin
            .from('api_keys')
            .update({ last_used_at: new Date().toISOString() })
            .eq('id', keyRow.id)
            .then(() => {}, () => {});

        next();
    } catch (err) {
        req.log?.error?.({ err }, 'API key auth error');
        return res.status(500).json({ error: 'Internal Server Error' });
    }
}

/**
 * v1 middleware stack: key auth first, then the rate limit keyed per API key
 * (keys are the identity on this surface — IP keying would share one bucket
 * across every consumer behind a NAT).
 */
function v1Stack() {
    return [
        apiKeyAuth,
        rateLimiter('standard', 'v1-api', { keyBy: (req) => req.apiKey?.id }),
    ];
}

module.exports = { apiKeyAuth, v1Stack, hashKey };
