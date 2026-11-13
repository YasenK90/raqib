'use strict';

const express = require('express');
const crypto = require('crypto');
const { supabaseAdmin, supabaseAuth } = require('../config/supabase');
const redis = require('../config/redis');
const { requireAuth, requireWorkspace, requireRole } = require('../middleware/auth');
const { rateLimiter } = require('../middleware/rateLimiter');
const { logger } = require('../config/logger');
const { t, SUPPORTED_LOCALES } = require('../i18n');
const { validateAlertPrefs } = require('../alerts/prefsValidation');

const log = logger.child({ component: 'auth' });
const router = express.Router();

// Fail-local lockout counter: same shape as the rate limiter's Redis-down
// fallback — per-process, bounded, only used when Redis is unreachable.
const lockoutFallback = (() => {
    const hits = new Map();
    return {
        incr(key) {
            const now = Date.now();
            const entry = hits.get(key);
            const count = entry && now - entry.at < 15 * 60 * 1000 ? entry.count + 1 : 1;
            hits.set(key, { count, at: now });
            if (hits.size > 10000) {
                const cutoff = now - 15 * 60 * 1000;
                for (const [k, v] of hits) {
                    if (v.at < cutoff) hits.delete(k);
                }
            }
            return count;
        },
    };
})();

// Rate limiting is applied per-route below (not blanket): the sensitive
// credential endpoints (signup/login/forgot-password/refresh) get `strict`
// (5/min), while the read endpoints the SPA polls on every page load
// (/me, /workspaces) get `standard` (100/min) so normal navigation and
// re-auth don't trip a 5/min ceiling and blank the app.

// ============================================================================
// POST /api/auth/signup — Register a new user (workspace auto-provisioned by DB trigger)
// ============================================================================
router.post('/signup', rateLimiter('strict', 'signup'), async (req, res) => {
    try {
        const { email, password, workspace_name } = req.body;

        if (!email || !password || !workspace_name) {
            return res.status(400).json({
                error: 'Bad Request',
                message: t('errors.auth.credentialsRequired', req.locale)
            });
        }

        // workspace_name becomes the auto-provisioned workspace's name — bound
        // it before it reaches the database.
        if (typeof workspace_name !== 'string' || !workspace_name.trim() || workspace_name.trim().length > 100) {
            return res.status(400).json({
                error: 'Bad Request',
                message: t('errors.auth.workspaceNameInvalid', req.locale)
            });
        }

        if (password.length < 8) {
            return res.status(400).json({
                error: 'Bad Request',
                message: t('errors.auth.passwordTooShort', req.locale)
            });
        }

        // 1. Create the auth user in Supabase
        //    The DB trigger (handle_new_user) auto-creates a workspace + owner membership
        const { data: authData, error: authError } = await supabaseAdmin.auth.admin.createUser({
            // Normalised the same way forgot-password does, so a Mixed-Case
            // signup and a lowercase reset lookup always describe one account.
            email: email.trim().toLowerCase(),
            password,
            // Unconfirmed: Supabase sends the verification link. The workspace
            // email is the alert recipient, so it must be proven before the
            // email channel will use it (see dispatch.js).
            email_confirm: false,
            user_metadata: { full_name: workspace_name }
        });

        if (authError) {
            if (authError.message.includes('already registered')) {
                return res.status(409).json({
                    error: 'Conflict',
                    message: t('errors.auth.emailTaken', req.locale)
                });
            }
            throw authError;
        }

        // 2. Fetch the auto-provisioned workspace via membership
        const { data: membership, error: memberErr } = await supabaseAdmin
            .from('memberships')
            .select('workspace_id, role, workspace:workspaces(*)')
            .eq('user_id', authData.user.id)
            .eq('role', 'owner')
            .single();

        if (memberErr || !membership?.workspace) {
            // Rollback: delete the auth user if workspace wasn't provisioned
            await supabaseAdmin.auth.admin.deleteUser(authData.user.id);
            throw new Error('Workspace auto-provisioning failed');
        }

        const workspace = membership.workspace;

        // No auto-signin: the account is unconfirmed, and Supabase has sent
        // the verification link. The user signs in after confirming.
        const adminEmails = (process.env.ADMIN_EMAILS || '')
            .split(',')
            .map(e => e.trim().toLowerCase())
            .filter(Boolean);
        const isAdmin = adminEmails.includes((authData.user.email || '').toLowerCase());

        return res.status(201).json({
            success: true,
            requires_email_verification: true,
            user: {
                id: authData.user.id,
                email: authData.user.email
            },
            workspace: {
                id: workspace.id,
                name: workspace.name,
                plan_tier: workspace.plan_tier,
                subscription_status: workspace.subscription_status,
                max_domains: workspace.max_domains
            },
            is_admin: isAdmin
        });
    } catch (err) {
        log.error({ err }, 'Signup error');
        return res.status(500).json({
            error: 'Registration Failed',
            message: t('errors.auth.signupFailed', req.locale)
        });
    }
});

// ============================================================================
// POST /api/auth/login — Authenticate and create session
// ============================================================================
router.post('/login', rateLimiter('strict', 'login'), async (req, res) => {
    try {
        const { email, password } = req.body;

        if (!email || !password) {
            return res.status(400).json({
                error: 'Bad Request',
                message: t('errors.auth.loginRequired', req.locale)
            });
        }

        const { data, error } = await supabaseAuth.auth.signInWithPassword({
            email,
            password
        });

        if (error) {
            // Lockout: per-email+IP counter in Redis — distributed credential
            // stuffing from rotating IPs is unbudgeted by the IP limiter alone.
            // Redis down degrades to an in-process counter (fail-local, the
            // same discipline as the rate limiter) instead of silently
            // disabling the lockout.
            const lockKey = `login-fail:${email.trim().toLowerCase()}:${req.ip || 'unknown'}`;
            let failures;
            try {
                failures = await redis.incr(lockKey);
                if (failures === 1) await redis.expire(lockKey, 900);
            } catch {
                failures = lockoutFallback.incr(lockKey);
            }
            if (failures >= 5) {
                log.warn({ email: email.trim().toLowerCase(), ip: req.ip, failures }, 'Login lockout engaged');
                // Columns match the schema (migration 30: record_id nullable).
                // Pre-auth events carry the email + IP in new_data — changed_by
                // is a UUID column and the actor is unknown here.
                supabaseAdmin.from('audit_logs').insert({
                    table_name: 'auth',
                    record_id: null,
                    operation: 'INSERT',
                    new_data: { event: 'login_lockout', email: email.trim().toLowerCase(), ip: req.ip || 'unknown', failures },
                    changed_by: null,
                    workspace_id: null
                }).catch((auditErr) => log.warn({ err: auditErr }, 'Lockout audit write failed'));
                return res.status(429).json({
                    error: 'Too Many Attempts',
                    message: t('errors.auth.lockedOut', req.locale),
                    retry_after: 900
                });
            }
            return res.status(401).json({
                error: 'Unauthorized',
                message: t('errors.auth.invalidCredentials', req.locale)
            });
        }

        await redis.del(`login-fail:${email.trim().toLowerCase()}:${req.ip || 'unknown'}`).catch(() => {});

        // Fetch workspace via membership
        const { data: membership } = await supabaseAdmin
            .from('memberships')
            .select('workspace_id, role, workspace:workspaces(id, name, email, logo_url, whatsapp_number, locale, subscription_status, plan_tier, max_domains, trial_ends_at, current_period_start, current_period_end, cancel_at_period_end, pending_plan_tier)')
            .eq('user_id', data.user.id)
            .limit(1)
            .single();

        const adminEmails = (process.env.ADMIN_EMAILS || '')
            .split(',')
            .map(e => e.trim().toLowerCase())
            .filter(Boolean);
        const isAdmin = adminEmails.includes((data.user.email || '').toLowerCase());

        return res.status(200).json({
            success: true,
            user: {
                id: data.user.id,
                email: data.user.email
            },
            workspace: membership?.workspace || null,
            is_admin: isAdmin,
            access_token: data.session.access_token
        });
    } catch (err) {
        log.error({ err }, 'Login error');
        return res.status(500).json({
            error: 'Login Failed',
            message: t('errors.auth.loginFailed', req.locale)
        });
    }
});

// ============================================================================
// POST /api/auth/logout — Revoke the caller's session server-side.
// requireAuth so the route has the access token; supabaseAdmin.signOut
// revokes the associated refresh token, so a stolen token dies here too
// (the SPA calls this before its own supabase.auth.signOut()).
// ============================================================================
router.post('/logout', rateLimiter('standard'), requireAuth, async (req, res) => {
    try {
        const { error } = await supabaseAdmin.auth.admin.signOut(req.accessToken);
        if (error) log.warn({ err: error }, 'Logout revoke failed (token may already be dead)');
        return res.status(200).json({ success: true, message: t('messages.auth.loggedOut', req.locale) });
    } catch (err) {
        log.error({ err }, 'Logout error');
        return res.status(500).json({
            error: 'LogoutFailed',
            message: t('errors.auth.logoutFailed', req.locale)
        });
    }
});

// ============================================================================
// POST /api/auth/forgot-password — Send password reset email (Supabase)
// ============================================================================
router.post('/forgot-password', rateLimiter('strict', 'forgot-password'), async (req, res) => {
    try {
        const { email } = req.body;
        if (!email || typeof email !== 'string') {
            return res.status(400).json({
                error: 'Bad Request',
                message: t('errors.auth.emailRequired', req.locale)
            });
        }
        const redirectTo = (process.env.FRONTEND_URL || '').replace(/\/$/, '') + '/login?reset=success';
        const { error } = await supabaseAdmin.auth.resetPasswordForEmail(email.trim().toLowerCase(), {
            redirectTo
        });
        if (error) {
            log.error({ err: error }, 'Forgot password error');
            // Supabase's raw message can name the auth service or SMTP relay —
            // keep it in the log, give the client the mapped string.
            return res.status(400).json({
                error: 'Request Failed',
                message: t('errors.auth.resetFailed', req.locale)
            });
        }
        return res.status(200).json({
            success: true,
            message: t('messages.auth.resetLinkSent', req.locale)
        });
    } catch (err) {
        log.error({ err }, 'Forgot password error');
        return res.status(500).json({
            error: 'PasswordResetFailed',
            message: t('errors.auth.resetFailed', req.locale)
        });
    }
});

// ============================================================================
// GET /api/auth/me — Get current user profile + workspace
// ============================================================================
router.get('/me', rateLimiter('standard'), requireAuth, async (req, res) => {
    try {
        // Fetch workspace via membership
        const { data: membership } = await supabaseAdmin
            .from('memberships')
            .select('workspace_id, role, workspace:workspaces(id, name, email, logo_url, whatsapp_number, locale, subscription_status, plan_tier, max_domains, trial_ends_at, current_period_start, current_period_end, cancel_at_period_end, pending_plan_tier, created_at)')
            .eq('user_id', req.user.id)
            .limit(1)
            .single();

        // Check admin status
        const adminEmails = (process.env.ADMIN_EMAILS || '')
            .split(',')
            .map(e => e.trim().toLowerCase())
            .filter(Boolean);
        const isAdmin = adminEmails.includes(req.user.email.toLowerCase());

        // Actor's UI locale — requireAuth already resolved it, so no second query
        const profile = { locale: req.locale };

        return res.status(200).json({
            success: true,
            user: {
                id: req.user.id,
                email: req.user.email
            },
            workspace: membership?.workspace || null,
            membership: membership ? { role: membership.role, workspace_id: membership.workspace_id } : null,
            profile,
            is_admin: isAdmin
        });
    } catch (err) {
        log.error({ err }, 'Me error');
        return res.status(500).json({
            error: 'ProfileFetchFailed',
            message: t('errors.auth.profileFetchFailed', req.locale)
        });
    }
});

// ============================================================================
// GET /api/auth/workspaces — List all workspaces the user belongs to
// ============================================================================
router.get('/workspaces', rateLimiter('standard'), requireAuth, async (req, res) => {
    try {
        const { data: memberships, error } = await supabaseAdmin
            .from('memberships')
            .select('role, workspace:workspaces(id, name, plan_tier, subscription_status, logo_url)')
            .eq('user_id', req.user.id)
            .order('created_at', { ascending: true });

        if (error) {
            log.error({ err: error }, 'Failed to fetch workspaces');
            return res.status(500).json({
                error: 'WorkspacesFetchFailed',
                message: t('errors.auth.workspacesFetchFailed', req.locale)
            });
        }

        const workspaces = (memberships || [])
            .filter(m => m.workspace)
            .map(m => ({
                id: m.workspace.id,
                name: m.workspace.name,
                plan_tier: m.workspace.plan_tier,
                subscription_status: m.workspace.subscription_status,
                logo_url: m.workspace.logo_url,
                role: m.role,
            }));

        return res.status(200).json({ success: true, workspaces });
    } catch (err) {
        log.error({ err }, 'Workspaces list error');
        return res.status(500).json({
                error: 'WorkspacesFetchFailed',
                message: t('errors.auth.workspacesFetchFailed', req.locale)
            });
    }
});

// ============================================================================
// PATCH /api/auth/workspace — Update the X-Workspace-Id workspace (name, whatsapp_number, locale)
// Owner/admin only. Scoped by the workspace header: a user with several
// memberships must never have "first membership wins" pick which one is edited.
// ============================================================================
router.patch('/workspace', rateLimiter('standard'), requireAuth, requireWorkspace, requireRole('owner', 'admin'), async (req, res) => {
    try {
        const allowed = ['name', 'whatsapp_number', 'locale', 'slack_webhook_url', 'telegram_chat_id', 'webhook_url'];
        const updates = {};
        for (const field of allowed) {
            if (req.body[field] !== undefined) {
                updates[field] = typeof req.body[field] === 'string' ? req.body[field].trim() : req.body[field];
            }
        }

        // Slack's incoming-webhook URL is the channel credential — bound its
        // shape so a mistyped pasted value cannot sit in the column looking
        // configured. Telegram chat ids are numeric strings (negative for
        // groups), stored as text.
        if (updates.slack_webhook_url !== undefined && updates.slack_webhook_url !== null && updates.slack_webhook_url !== ''
            && !/^https:\/\/hooks\.slack\.com\//.test(updates.slack_webhook_url)) {
            return res.status(400).json({
                error: 'InvalidSlackWebhook',
                message: t('errors.auth.invalidSlackWebhook', req.locale)
            });
        }
        if (updates.telegram_chat_id !== undefined && updates.telegram_chat_id !== null && updates.telegram_chat_id !== ''
            && !/^-?\d{1,20}$/.test(String(updates.telegram_chat_id))) {
            return res.status(400).json({
                error: 'InvalidTelegramChat',
                message: t('errors.auth.invalidTelegramChat', req.locale)
            });
        }
        // Webhook URLs are POSTed incident payloads containing workspace data —
        // https only, so the workspace's incident stream cannot leak in
        // plaintext to a mistyped destination.
        if (updates.webhook_url !== undefined && updates.webhook_url !== null && updates.webhook_url !== ''
            && !/^https:\/\/./.test(updates.webhook_url)) {
            return res.status(400).json({
                error: 'InvalidWebhookUrl',
                message: t('errors.auth.invalidWebhookUrl', req.locale)
            });
        }
        // Signing: setting or changing the URL rotates the webhook secret —
        // the receiver verifies X-Sentinel-Signature against it (see
        // src/alerts/webhook.js). Clearing the URL clears the secret. An
        // unchanged URL never rotates (the editor sends the field on every
        // save — mirroring the custom_domain_token discipline).
        if (updates.webhook_url !== undefined) {
            const { data: existing } = await supabaseAdmin
                .from('workspaces')
                .select('webhook_url')
                .eq('id', req.workspace.id)
                .maybeSingle();
            if ((existing?.webhook_url || null) !== (updates.webhook_url || null)) {
                updates.webhook_secret = updates.webhook_url
                    ? crypto.randomBytes(32).toString('hex')
                    : null;
            }
        }
        // locale drives notification rendering, so an unsupported value would
        // silently fall back at send time. Reject it here instead.
        if (updates.locale !== undefined && !SUPPORTED_LOCALES.includes(updates.locale)) {
            return res.status(400).json({
                error: 'UnsupportedLocale',
                message: t('errors.auth.unsupportedLocale', req.locale)
            });
        }

        // Workspace-level alert defaults. Domains inherit these and may override
        // individual fields. Validated here because the column is JSONB and would
        // otherwise accept a misspelled key that does nothing.
        if (req.body.alert_prefs !== undefined) {
            const check = validateAlertPrefs(req.body.alert_prefs);
            if (!check.ok) {
                return res.status(400).json({ error: 'InvalidAlertPrefs', message: check.error });
            }
            updates.alert_prefs = check.value;
        }

        if (Object.keys(updates).length === 0) {
            return res.status(400).json({
                error: 'NoFieldsToUpdate',
                message: t('errors.auth.noFieldsToUpdate', req.locale)
            });
        }

        const { data: workspace, error } = await supabaseAdmin
            .from('workspaces')
            .update(updates)
            .eq('id', req.workspace.id)
            .select()
            .single();

        if (error) throw error;
        if (!workspace) {
            return res.status(404).json({
                error: 'WorkspaceNotFound',
                message: t('errors.admin.workspaceNotFound', req.locale)
            });
        }
        // The signing secret surfaces exactly once — when it was just set or
        // rotated. The GET never returns it.
        const rotatedSecret = updates.webhook_secret && workspace.webhook_secret === updates.webhook_secret
            ? updates.webhook_secret
            : undefined;
        if (rotatedSecret) {
            delete workspace.webhook_secret;
            workspace.webhook_secret_rotated = rotatedSecret;
        }
        return res.status(200).json({ success: true, workspace });
    } catch (err) {
        log.error({ err }, 'Update workspace error');
        return res.status(500).json({
            error: 'WorkspaceUpdateFailed',
            message: t('errors.auth.workspaceUpdateFailed', req.locale)
        });
    }
});

// ============================================================================
// PATCH /api/auth/profile — Update the caller's own preferences
// ============================================================================
router.patch('/profile', rateLimiter('standard'), requireAuth, async (req, res) => {
    try {
        const { locale } = req.body;

        if (locale === undefined) {
            return res.status(400).json({
                error: 'NoFieldsToUpdate',
                message: t('errors.auth.noFieldsToUpdate', req.locale)
            });
        }
        if (!SUPPORTED_LOCALES.includes(locale)) {
            return res.status(400).json({
                error: 'UnsupportedLocale',
                message: t('errors.auth.unsupportedLocale', req.locale)
            });
        }

        // Scoped to req.user.id, so a caller can only ever update their own row.
        // No id is taken from the request body.
        const { data: profile, error } = await supabaseAdmin
            .from('profiles')
            .update({ locale })
            .eq('user_id', req.user.id)
            .select('locale')
            .single();

        if (error) throw error;
        if (!profile) {
            return res.status(404).json({
                error: 'ProfileNotFound',
                message: t('errors.auth.profileNotFound', req.locale)
            });
        }

        return res.status(200).json({ success: true, profile });
    } catch (err) {
        log.error({ err }, 'Update profile error');
        return res.status(500).json({
            error: 'ProfileUpdateFailed',
            message: t('errors.auth.profileUpdateFailed', req.locale)
        });
    }
});

module.exports = router;
