'use strict';

const crypto = require('crypto');
const express = require('express');
const { supabaseAdmin } = require('../config/supabase');
const { requireAuth, requireWorkspace, requireRole } = require('../middleware/auth');
const { rateLimiter } = require('../middleware/rateLimiter');
const { logger } = require('../config/logger');
const { t } = require('../i18n');

const log = logger.child({ component: 'invites' });
const router = express.Router();

const INVITE_EXPIRY_DAYS = 7;
const FRONTEND_URL = (process.env.FRONTEND_URL || '').replace(/\/$/, '');
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Invitation tokens are stored only as their SHA-256 hash (migration 09): the
// raw token exists in the invite URL and nowhere at rest. Lookups hash the
// presented value and hit a unique index — no token comparison, no plaintext
// for a table read or a leaked dump to expose.
function hashToken(rawToken) {
    return crypto.createHash('sha256').update(rawToken, 'utf8').digest('hex');
}

// ============================================================================
// POST /api/workspaces/:workspaceId/invites — Create an invitation link
// Owner/Admin only. Returns a shareable URL with a secure token.
// ============================================================================
router.post(
    '/workspaces/:workspaceId/invites',
    rateLimiter('strict', 'invite-create'),
    requireAuth,
    requireWorkspace,
    requireRole('owner', 'admin'),
    async (req, res) => {
        try {
            const { email, role } = req.body;

            if (!email || typeof email !== 'string') {
                return res.status(400).json({
                    error: 'EmailRequired',
                    message: t('errors.invites.emailRequired', req.locale)
                });
            }

            const normalizedEmail = email.trim().toLowerCase();

            if (!EMAIL_RE.test(normalizedEmail) || normalizedEmail.length > 255) {
                return res.status(400).json({
                    error: 'InvalidEmail',
                    message: t('errors.invites.invalidEmail', req.locale)
                });
            }

            // Validate role — owners can't be invited, only assigned at creation
            const allowedRoles = ['admin', 'member'];
            const inviteRole = allowedRoles.includes(role) ? role : 'member';

            // Members can only invite other members
            if (req.membership.role === 'admin' && inviteRole === 'admin') {
                return res.status(403).json({
                    error: 'OwnerOnlyInvitesAdmins',
                    message: t('errors.invites.ownerOnlyInvitesAdmins', req.locale)
                });
            }

            // Check if user is already a member
            // Check if user with this email is already a member
            const { data: { users } } = await supabaseAdmin.auth.admin.listUsers({
                filter: { email: normalizedEmail },
                page: 1,
                perPage: 1
            });

            if (users && users.length > 0) {
                const { data: existingMember } = await supabaseAdmin
                    .from('memberships')
                    .select('id')
                    .eq('workspace_id', req.workspace.id)
                    .eq('user_id', users[0].id)
                    .maybeSingle();

                if (existingMember) {
                    return res.status(409).json({
                        error: 'AlreadyMember',
                        message: t('errors.invites.alreadyMember', req.locale)
                    });
                }
            }

            // Check for existing pending invite
            const { data: existingInvite } = await supabaseAdmin
                .from('invitations')
                .select('id, expires_at')
                .eq('workspace_id', req.workspace.id)
                .eq('email', normalizedEmail)
                .maybeSingle();

            if (existingInvite) {
                // If expired, delete and allow re-invite; otherwise reject
                if (new Date(existingInvite.expires_at) > new Date()) {
                    return res.status(409).json({
                        error: 'AlreadyInvited',
                        message: t('errors.invites.alreadyInvited', req.locale)
                    });
                }
                await supabaseAdmin
                    .from('invitations')
                    .delete()
                    .eq('id', existingInvite.id);
            }

            // Generate secure token — 256 bits. Only its hash is stored.
            const token = crypto.randomBytes(32).toString('hex');
            const expiresAt = new Date();
            expiresAt.setDate(expiresAt.getDate() + INVITE_EXPIRY_DAYS);

            const { data: invitation, error: insertErr } = await supabaseAdmin
                .from('invitations')
                .insert({
                    workspace_id: req.workspace.id,
                    email: normalizedEmail,
                    role: inviteRole,
                    token_hash: hashToken(token),
                    invited_by: req.user.id,
                    expires_at: expiresAt.toISOString()
                })
                .select('id, email, role, expires_at, created_at')
                .single();

            if (insertErr) {
                if (insertErr.code === '23505') {
                    return res.status(409).json({
                        error: 'AlreadyInvited',
                        message: t('errors.invites.alreadyInvited', req.locale)
                    });
                }
                throw insertErr;
            }

            const inviteUrl = `${FRONTEND_URL}/invite?token=${token}`;

            log.info({
                workspaceId: req.workspace.id,
                email: normalizedEmail,
                role: inviteRole,
                invitedBy: req.user.id
            }, 'Invitation created');

            return res.status(201).json({
                success: true,
                invitation: {
                    ...invitation,
                    invite_url: inviteUrl
                }
            });
        } catch (err) {
            log.error({ err }, 'Create invitation error');
            return res.status(500).json({
                error: 'InviteCreateFailed',
                message: t('errors.invites.createFailed', req.locale)
            });
        }
    }
);

// ============================================================================
// GET /api/workspaces/:workspaceId/invites — List pending invitations
// Owner/Admin only.
// ============================================================================
router.get(
    '/workspaces/:workspaceId/invites',
    rateLimiter('standard'),
    requireAuth,
    requireWorkspace,
    requireRole('owner', 'admin'),
    async (req, res) => {
        try {
            const { data: invitations, error } = await supabaseAdmin
                .from('invitations')
                .select('id, email, role, invited_by, expires_at, created_at')
                .eq('workspace_id', req.workspace.id)
                .order('created_at', { ascending: false });

            if (error) throw error;

            // Mark expired ones
            const now = new Date();
            const enriched = (invitations || []).map(inv => ({
                ...inv,
                is_expired: new Date(inv.expires_at) < now
            }));

            return res.status(200).json({ success: true, invitations: enriched });
        } catch (err) {
            log.error({ err }, 'List invitations error');
            return res.status(500).json({
                error: 'InvitesFetchFailed',
                message: t('errors.invites.fetchFailed', req.locale)
            });
        }
    }
);

// ============================================================================
// DELETE /api/workspaces/:workspaceId/invites/:inviteId — Revoke an invitation
// Owner/Admin only.
// ============================================================================
router.delete(
    '/workspaces/:workspaceId/invites/:inviteId',
    rateLimiter('standard'),
    requireAuth,
    requireWorkspace,
    requireRole('owner', 'admin'),
    async (req, res) => {
        try {
            if (!UUID_RE.test(req.params.inviteId)) {
                return res.status(400).json({
                    error: 'InvalidInviteId',
                    message: t('errors.invites.invalidInviteId', req.locale)
                });
            }

            const { error } = await supabaseAdmin
                .from('invitations')
                .delete()
                .eq('id', req.params.inviteId)
                .eq('workspace_id', req.workspace.id);

            if (error) throw error;

            log.info({ inviteId: req.params.inviteId, workspaceId: req.workspace.id }, 'Invitation revoked');
            return res.status(200).json({ success: true, message: t('messages.invites.revoked', req.locale) });
        } catch (err) {
            log.error({ err }, 'Revoke invitation error');
            return res.status(500).json({
                error: 'InviteRevokeFailed',
                message: t('errors.invites.revokeFailed', req.locale)
            });
        }
    }
);

// ============================================================================
// POST /api/invites/accept — Accept an invitation using a token
// Requires auth (user must have a Supabase account). No workspace middleware.
// ============================================================================
router.post(
    '/invites/accept',
    rateLimiter('strict', 'invite-accept'),
    requireAuth,
    async (req, res) => {
        try {
            const { token } = req.body;

            if (!token || typeof token !== 'string') {
                return res.status(400).json({
                    error: 'TokenRequired',
                    message: t('errors.invites.tokenRequired', req.locale)
                });
            }

            // Fetch invitation by the hash of the presented token. A wrong
            // guess hashes to a value with no row, and cannot leak anything
            // about the real token through timing.
            const { data: invitation, error: fetchErr } = await supabaseAdmin
                .from('invitations')
                .select('id, workspace_id, email, role, expires_at')
                .eq('token_hash', hashToken(token))
                .maybeSingle();

            if (fetchErr || !invitation) {
                return res.status(404).json({
                    error: 'InvalidInvite',
                    message: t('errors.invites.invalidToken', req.locale)
                });
            }

            // Check expiry
            if (new Date(invitation.expires_at) < new Date()) {
                // Clean up expired token
                await supabaseAdmin
                    .from('invitations')
                    .delete()
                    .eq('id', invitation.id);

                return res.status(410).json({
                    error: 'InviteExpired',
                    message: t('errors.invites.expired', req.locale)
                });
            }

            // Verify the accepting user's email matches the invite
            const userEmail = (req.user.email || '').toLowerCase();
            if (userEmail !== invitation.email) {
                return res.status(403).json({
                    error: 'InviteEmailMismatch',
                    message: t('errors.invites.emailMismatch', req.locale)
                });
            }

            // Check if already a member
            const { data: existingMember } = await supabaseAdmin
                .from('memberships')
                .select('id')
                .eq('workspace_id', invitation.workspace_id)
                .eq('user_id', req.user.id)
                .maybeSingle();

            if (existingMember) {
                // Already a member — clean up the invite and return success
                await supabaseAdmin
                    .from('invitations')
                    .delete()
                    .eq('id', invitation.id);

                return res.status(200).json({
                    success: true,
                    message: t('errors.invites.selfAlreadyMember', req.locale),
                    workspace_id: invitation.workspace_id
                });
            }

            // Insert membership
            const { error: memberErr } = await supabaseAdmin
                .from('memberships')
                .insert({
                    workspace_id: invitation.workspace_id,
                    user_id: req.user.id,
                    role: invitation.role
                });

            if (memberErr) {
                if (memberErr.code === '23505') {
                    // Race condition — already inserted
                    await supabaseAdmin
                        .from('invitations')
                        .delete()
                        .eq('id', invitation.id);

                    return res.status(200).json({
                        success: true,
                        message: t('errors.invites.selfAlreadyMember', req.locale),
                        workspace_id: invitation.workspace_id
                    });
                }
                throw memberErr;
            }

            // Delete the used invitation
            await supabaseAdmin
                .from('invitations')
                .delete()
                .eq('id', invitation.id);

            // Fetch workspace name for the response
            const { data: workspace } = await supabaseAdmin
                .from('workspaces')
                .select('id, name')
                .eq('id', invitation.workspace_id)
                .single();

            log.info({
                userId: req.user.id,
                workspaceId: invitation.workspace_id,
                role: invitation.role
            }, 'Invitation accepted');

            return res.status(200).json({
                success: true,
                message: t('messages.invites.joined', req.locale, {
                    workspace: workspace?.name || t('messages.invites.workspaceFallback', req.locale),
                    role: invitation.role
                }),
                workspace_id: invitation.workspace_id,
                role: invitation.role
            });
        } catch (err) {
            log.error({ err }, 'Accept invitation error');
            return res.status(500).json({
                error: 'InviteAcceptFailed',
                message: t('errors.invites.acceptFailed', req.locale)
            });
        }
    }
);

module.exports = router;
