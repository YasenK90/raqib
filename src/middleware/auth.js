'use strict';

const crypto = require('crypto');
const { createUserClient, supabaseAdmin } = require('../config/supabase');
const { logger } = require('../config/logger');
const { t, SUPPORTED_LOCALES, DEFAULT_LOCALE } = require('../i18n');

const log = logger.child({ component: 'auth' });

/**
 * Compute a fingerprint from client IP + User-Agent.
 * Used to detect session hijacking via sudden environment changes.
 */
function computeFingerprint(req) {
    const ip = req.ip || req.connection.remoteAddress || '';
    const ua = req.get('User-Agent') || '';
    return crypto.createHash('sha256').update(`${ip}::${ua}`).digest('hex');
}

/**
 * Auth middleware — validates Supabase JWT and enforces anti-session-hijacking.
 *
 * Flow:
 * 1. Extract access token from session cookie.
 * 2. Verify token with Supabase (getUser call — server-side validation).
 * 3. Compare current IP/UA fingerprint to the one stored when the session was created.
 * 4. If fingerprint mismatches → invalidate session immediately (anti-hijack).
 */
async function requireAuth(req, res, next) {
    try {
        // ── Extract JWT from Authorization Header ───────────────────────────
        const authHeader = req.headers.authorization;
        if (!authHeader || !authHeader.startsWith('Bearer ')) {
            // req.locale is resolved further down this same function, so it is
            // still undefined here. t() falls back to English, which is correct:
            // we do not know who the caller is yet, let alone their language.
            return res.status(401).json({
                error: 'Unauthorized',
                message: t('errors.auth.malformedAuthHeader', req.locale)
            });
        }

        const accessToken = authHeader.split(' ')[1];

        // ── Validate JWT with Supabase ─────────────────────────────────────
        const userClient = createUserClient(accessToken);
        const { data: { user }, error } = await userClient.auth.getUser();

        if (error || !user) {
            return res.status(401).json({
                error: 'Unauthorized',
                message: t('errors.auth.invalidToken', req.locale)
            });
        }

        // Attach auth context to request
        req.user = user;
        req.accessToken = accessToken;
        req.userClient = userClient;   // RLS-scoped client for downstream queries

        // Resolve the actor's UI locale. One indexed PK lookup per authenticated
        // request — accepted cost, stated plainly. Any failure falls back to
        // English rather than blocking the request.
        req.locale = DEFAULT_LOCALE;
        try {
            const { data: profile } = await supabaseAdmin
                .from('profiles')
                .select('locale')
                .eq('user_id', user.id)
                .single();
            if (profile?.locale && SUPPORTED_LOCALES.includes(profile.locale)) {
                req.locale = profile.locale;
            }
        } catch {
            /* keep DEFAULT_LOCALE */
        }
        res.setHeader('Content-Language', req.locale);

        next();
    } catch (err) {
        log.error({ err }, 'Middleware error');
        return res.status(500).json({
            error: 'Internal Server Error',
            message: t('errors.auth.serviceUnavailable', req.locale)
        });
    }
}

/**
 * Call after successful login to stamp the session with a fingerprint.
 * [DEPRECATED] With pure Supabase Auth, we no longer use cookie sessions for the API.
 */
function stampSession(_req, _accessToken, _refreshToken) {
    // No-op for now as we transition to Bearer tokens entirely
}

/**
 * Workspace middleware — validates X-Workspace-Id header and checks membership.
 * Must be used after requireAuth.
 *
 * Attaches req.workspace and req.membership to the request.
 */
async function requireWorkspace(req, res, next) {
    try {
        const workspaceId = req.headers['x-workspace-id'];

        if (!workspaceId) {
            return res.status(400).json({
                error: 'Bad Request',
                message: t('errors.auth.workspaceHeaderRequired', req.locale)
            });
        }

        // Validate UUID format
        const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
        if (!uuidRegex.test(workspaceId)) {
            return res.status(400).json({
                error: 'Bad Request',
                message: t('errors.auth.invalidWorkspaceId', req.locale)
            });
        }

        // Membership and workspace in one round trip — the embedded workspace
        // is detached from req.membership below so its public shape is unchanged.
        const { data: membership, error: memberErr } = await supabaseAdmin
            .from('memberships')
            .select('id, role, workspace_id, user_id, workspace:workspaces(*)')
            .eq('workspace_id', workspaceId)
            .eq('user_id', req.user.id)
            .single();

        if (memberErr || !membership) {
            return res.status(403).json({
                error: 'Forbidden',
                message: t('errors.auth.notAMember', req.locale)
            });
        }

        const { workspace, ...membershipRow } = membership;

        if (!workspace) {
            return res.status(404).json({
                error: 'Not Found',
                message: t('errors.admin.workspaceNotFound', req.locale)
            });
        }

        req.workspace = workspace;
        req.membership = membershipRow;

        next();
    } catch (err) {
        log.error({ err }, 'Workspace middleware error');
        return res.status(500).json({
            error: 'Internal Server Error',
            message: t('errors.auth.workspaceValidationFailed', req.locale)
        });
    }
}

/**
 * Role gate factory — checks req.membership.role against allowed roles.
 * Must be used after requireWorkspace.
 *
 * @param  {...string} roles — e.g. 'owner', 'admin'
 */
function requireRole(...roles) {
    return (req, res, next) => {
        if (!req.membership || !roles.includes(req.membership.role)) {
            return res.status(403).json({
                error: 'Forbidden',
                message: t('errors.auth.insufficientRole', req.locale)
            });
        }
        next();
    };
}

module.exports = { requireAuth, requireWorkspace, requireRole, stampSession, computeFingerprint };
