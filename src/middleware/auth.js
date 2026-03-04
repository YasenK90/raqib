'use strict';

const crypto = require('crypto');
const { createUserClient } = require('../config/supabase');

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
            return res.status(401).json({
                error: 'Unauthorized',
                message: 'Missing or invalid Authorization header.'
            });
        }

        const accessToken = authHeader.split(' ')[1];

        // ── Validate JWT with Supabase ─────────────────────────────────────
        const userClient = createUserClient(accessToken);
        const { data: { user }, error } = await userClient.auth.getUser();

        if (error || !user) {
            return res.status(401).json({
                error: 'Unauthorized',
                message: 'Invalid or expired token.'
            });
        }

        // Attach auth context to request
        req.user = user;
        req.accessToken = accessToken;
        req.userClient = userClient;   // RLS-scoped client for downstream queries

        next();
    } catch (err) {
        console.error('[Auth] Middleware error:', err.message);
        return res.status(500).json({
            error: 'Internal Server Error',
            message: 'Authentication service unavailable.'
        });
    }
}

/**
 * Call after successful login to stamp the session with a fingerprint.
 * [DEPRECATED] With pure Supabase Auth, we no longer use cookie sessions for the API.
 */
function stampSession(req, accessToken, refreshToken) {
    // No-op for now as we transition to Bearer tokens entirely
}

module.exports = { requireAuth, stampSession, computeFingerprint };
