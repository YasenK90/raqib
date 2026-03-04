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
            }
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

        return res.status(200).json({
            success: true,
            user: {
                id: data.user.id,
                email: data.user.email
            },
            agency: agency || null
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
// POST /api/auth/sync — Sync OAuth session from frontend to backend
// ============================================================================
router.post('/sync', async (req, res) => {
    try {
        const { access_token, refresh_token } = req.body;

        if (!access_token || !refresh_token) {
            return res.status(400).json({ error: 'Tokens are required.' });
        }

        // 1. Verify the access token with Supabase
        const { data: { user }, error } = await supabaseAdmin.auth.getUser(access_token);

        if (error || !user) {
            return res.status(401).json({ error: 'Invalid token.' });
        }

        // 2. Check if an agency exists for this user
        let { data: agency } = await supabaseAdmin
            .from('agencies')
            .select('id, name, email, logo_url, whatsapp_number, subscription_status, plan_tier, max_domains')
            .eq('auth_user_id', user.id)
            .single();

        // 3. Auto-provision agency if it doesn't exist (e.g. first-time Google Sign-In)
        if (!agency) {
            const { data: newAgency, error: agencyError } = await supabaseAdmin
                .from('agencies')
                .insert({
                    auth_user_id: user.id,
                    name: user.user_metadata?.full_name || 'My Agency',
                    email: user.email,
                    subscription_status: 'trialing',
                    plan_tier: 'starter',
                    max_domains: 10,
                    logo_url: user.user_metadata?.avatar_url || null
                })
                .select()
                .single();

            if (agencyError) throw agencyError;
            agency = newAgency;
        }

        // 4. Stamp session cookie for subsequent API calls
        stampSession(req, access_token, refresh_token);

        return res.status(200).json({
            success: true,
            user: { id: user.id, email: user.email },
            agency
        });

    } catch (err) {
        console.error('[Auth] Sync error:', err.message);
        return res.status(500).json({ error: 'Failed to sync session.' });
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

        return res.status(200).json({
            success: true,
            user: {
                id: req.user.id,
                email: req.user.email
            },
            agency: agency || null
        });
    } catch (err) {
        console.error('[Auth] Me error:', err.message);
        return res.status(500).json({ error: 'Failed to fetch profile.' });
    }
});

module.exports = router;
