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
        const accessToken = req.session?.accessToken;

        if (!accessToken) {
            return res.status(401).json({
                error: 'Unauthorized',
                message: 'No active session. Please log in.'
            });
        }

        // ── Anti-Session Hijacking: fingerprint check ──────────────────────
        const currentFingerprint = computeFingerprint(req);
        const storedFingerprint = req.session.fingerprint;

        if (storedFingerprint && storedFingerprint !== currentFingerprint) {
            // Sudden IP/User-Agent change detected — possible session hijacking
            console.warn(
                `[Auth] Session hijack detected! ` +
                `Stored: ${storedFingerprint.slice(0, 12)}... ` +
                `Current: ${currentFingerprint.slice(0, 12)}... ` +
                `IP: ${req.ip}`
            );

            // Destroy the session immediately
            req.session = null;

            return res.status(401).json({
                error: 'Session Invalidated',
                message: 'Security anomaly detected. Please re-authenticate.'
            });
        }

        // ── Validate JWT with Supabase ─────────────────────────────────────
        const userClient = createUserClient(accessToken);
        const { data: { user }, error } = await userClient.auth.getUser();

        if (error || !user) {
            req.session = null;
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
 */
function stampSession(req, accessToken, refreshToken) {
    req.session.accessToken = accessToken;
    req.session.refreshToken = refreshToken;
    req.session.fingerprint = computeFingerprint(req);
    req.session.createdAt = Date.now();
}

module.exports = { requireAuth, stampSession, computeFingerprint };
