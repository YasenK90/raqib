'use strict';

const express = require('express');
const { supabaseAdmin } = require('../config/supabase');
const { requireAuth, stampSession } = require('../middleware/auth');
const { rateLimiter } = require('../middleware/rateLimiter');

const router = express.Router();

// ── Strict rate-limiting on all auth routes (5 req/min) ────────────────────
router.use(rateLimiter('strict'));

// ============================================================================
// POST /api/auth/signup — Register a new agency
// ============================================================================
router.post('/signup', async (req, res) => {
    try {
        const { email, password, agency_name } = req.body;

        if (!email || !password || !agency_name) {
            return res.status(400).json({
                error: 'Bad Request',
                message: 'email, password, and agency_name are required.'
            });
        }

        if (password.length < 8) {
            return res.status(400).json({
                error: 'Bad Request',
                message: 'Password must be at least 8 characters.'
            });
        }

        // 1. Create the auth user in Supabase
        const { data: authData, error: authError } = await supabaseAdmin.auth.admin.createUser({
            email,
            password,
            email_confirm: true    // auto-confirm for now (can enable email verification later)
        });

        if (authError) {
            if (authError.message.includes('already registered')) {
                return res.status(409).json({
                    error: 'Conflict',
                    message: 'An account with this email already exists.'
                });
            }
            throw authError;
        }

        // 2. Auto-provision the agency row (using service role to bypass RLS)
        const { data: agency, error: agencyError } = await supabaseAdmin
            .from('agencies')
            .insert({
                auth_user_id: authData.user.id,
                name: agency_name,
                email: email,
                subscription_status: 'trialing',
                plan_tier: 'starter',
                max_domains: 10
            })
            .select()
            .single();

        if (agencyError) {
            // Rollback: delete the auth user if agency creation fails
            await supabaseAdmin.auth.admin.deleteUser(authData.user.id);
            throw agencyError;
        }

        // 3. Sign in to get tokens
        const { data: signInData, error: signInError } = await supabaseAdmin.auth.signInWithPassword({
            email,
            password
        });

        if (signInError) throw signInError;

        // 4. Stamp session with tokens + fingerprint
        stampSession(req, signInData.session.access_token, signInData.session.refresh_token);

        const adminEmails = (process.env.ADMIN_EMAILS || '')
            .split(',')
            .map(e => e.trim().toLowerCase())
            .filter(Boolean);
        const isAdmin = adminEmails.includes((authData.user.email || '').toLowerCase());

        return res.status(201).json({
            success: true,
            user: {
                id: authData.user.id,
                email: authData.user.email
            },
            agency: {
                id: agency.id,
                name: agency.name,
                plan_tier: agency.plan_tier,
                subscription_status: agency.subscription_status,
                max_domains: agency.max_domains
            },
            is_admin: isAdmin,
            access_token: signInData.session.access_token,
            refresh_token: signInData.session.refresh_token
        });
    } catch (err) {
        console.error('[Auth] Signup error:', err.message);
        return res.status(500).json({
            error: 'Registration Failed',
            message: 'Unable to create account. Please try again.'
        });
    }
});

// ============================================================================
// POST /api/auth/login — Authenticate and create session
// ============================================================================
router.post('/login', async (req, res) => {
    try {
        const { email, password } = req.body;

        if (!email || !password) {
            return res.status(400).json({
                error: 'Bad Request',
                message: 'email and password are required.'
            });
        }

        const { data, error } = await supabaseAdmin.auth.signInWithPassword({
            email,
            password
        });

        if (error) {
            return res.status(401).json({
                error: 'Unauthorized',
                message: 'Invalid email or password.'
            });
        }

        // Stamp session
        stampSession(req, data.session.access_token, data.session.refresh_token);

        // Fetch agency profile
        const { data: agency } = await supabaseAdmin
            .from('agencies')
            .select('id, name, email, logo_url, whatsapp_number, subscription_status, plan_tier, max_domains')
            .eq('auth_user_id', data.user.id)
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
            agency: agency || null,
            is_admin: isAdmin,
            access_token: data.session.access_token,
            refresh_token: data.session.refresh_token
        });
    } catch (err) {
        console.error('[Auth] Login error:', err.message);
        return res.status(500).json({
            error: 'Login Failed',
            message: 'Unable to sign in. Please try again.'
        });
    }
});

// ============================================================================
// POST /api/auth/logout — Destroy session
// ============================================================================
router.post('/logout', (req, res) => {
    req.session = null;
    return res.status(200).json({ success: true, message: 'Logged out.' });
});

// ============================================================================
// POST /api/auth/forgot-password — Send password reset email (Supabase)
// ============================================================================
router.post('/forgot-password', async (req, res) => {
    try {
        const { email } = req.body;
        if (!email || typeof email !== 'string') {
            return res.status(400).json({
                error: 'Bad Request',
                message: 'Email is required.'
            });
        }
        const redirectTo = (process.env.FRONTEND_URL || '').replace(/\/$/, '') + '/login?reset=success';
        const { error } = await supabaseAdmin.auth.resetPasswordForEmail(email.trim().toLowerCase(), {
            redirectTo
        });
        if (error) {
            console.error('[Auth] Forgot password error:', error.message);
            return res.status(400).json({
                error: 'Request Failed',
                message: error.message
            });
        }
        return res.status(200).json({
            success: true,
            message: 'If an account exists for this email, you will receive a password reset link.'
        });
    } catch (err) {
        console.error('[Auth] Forgot password error:', err.message);
        return res.status(500).json({ error: 'Failed to send reset email.' });
    }
});

// ============================================================================
// POST /api/auth/refresh — Refresh access token using stored refresh token
// ============================================================================
router.post('/refresh', async (req, res) => {
    try {
        const refreshToken = req.session?.refreshToken;

        if (!refreshToken) {
            return res.status(401).json({
                error: 'Unauthorized',
                message: 'No refresh token available. Please log in again.'
            });
        }

        const { data, error } = await supabaseAdmin.auth.refreshSession({
            refresh_token: refreshToken
        });

        if (error || !data.session) {
            req.session = null;
            return res.status(401).json({
                error: 'Token Expired',
                message: 'Session expired. Please log in again.'
            });
        }

        // Re-stamp session with new tokens
        stampSession(req, data.session.access_token, data.session.refresh_token);

        return res.status(200).json({
            success: true,
            expiresAt: data.session.expires_at
        });
    } catch (err) {
        console.error('[Auth] Refresh error:', err.message);
        return res.status(500).json({ error: 'Token refresh failed.' });
    }
});

// ============================================================================
// GET /api/auth/me — Get current user profile + agency
// ============================================================================
router.get('/me', requireAuth, async (req, res) => {
    try {
        const { data: agency } = await req.userClient
            .from('agencies')
            .select('id, name, email, logo_url, whatsapp_number, subscription_status, plan_tier, max_domains, created_at')
            .single();

        // Check admin status
        const adminEmails = (process.env.ADMIN_EMAILS || '')
            .split(',')
            .map(e => e.trim().toLowerCase())
            .filter(Boolean);
        const isAdmin = adminEmails.includes(req.user.email.toLowerCase());

        return res.status(200).json({
            success: true,
            user: {
                id: req.user.id,
                email: req.user.email
            },
            agency: agency || null,
            is_admin: isAdmin
        });
    } catch (err) {
        console.error('[Auth] Me error:', err.message);
        return res.status(500).json({ error: 'Failed to fetch profile.' });
    }
});

// ============================================================================
// PATCH /api/auth/agency — Update current user's agency (name, whatsapp_number)
// ============================================================================
router.patch('/agency', requireAuth, async (req, res) => {
    try {
        const allowed = ['name', 'whatsapp_number'];
        const updates = {};
        for (const field of allowed) {
            if (req.body[field] !== undefined) {
                updates[field] = typeof req.body[field] === 'string' ? req.body[field].trim() : req.body[field];
            }
        }
        if (Object.keys(updates).length === 0) {
            return res.status(400).json({ error: 'No valid fields to update.' });
        }
        const { data: agency, error } = await req.userClient
            .from('agencies')
            .update(updates)
            .eq('auth_user_id', req.user.id)
            .select()
            .single();
        if (error) throw error;
        if (!agency) {
            return res.status(404).json({ error: 'Agency not found.' });
        }
        return res.status(200).json({ success: true, agency });
    } catch (err) {
        console.error('[Auth] Update agency error:', err.message);
        return res.status(500).json({ error: 'Failed to update agency.' });
    }
});

module.exports = router;
