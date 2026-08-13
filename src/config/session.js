'use strict';

const cookieSession = require('cookie-session');

/**
 * Secure cookie-session middleware configuration.
 * HttpOnly — prevents JS access to cookies (XSS mitigation)
 * Secure   — cookies only sent over HTTPS
 * SameSite — strict prevents CSRF via cross-origin requests
 *
 * SESSION_SECRET must be set in production. A non-production fallback exists so
 * the server still boots for local dev and the CI smoke check
 * (`node -e "require('./server.js')"`) which run without a .env file — failing
 * there would be noise, not a signal. Production with no secret is a misconfig
 * and should fail loud, so the fallback is gated to NODE_ENV !== 'production'.
 */
const secret = process.env.SESSION_SECRET
    || (process.env.NODE_ENV === 'production' ? undefined : 'dev-insecure-session-secret');

if (!secret) {
    throw new Error('SESSION_SECRET environment variable is required in production.');
}

const sessionConfig = cookieSession({
    name: '__session',
    secret,
    maxAge: 24 * 60 * 60 * 1000,    // 24 hours
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    signed: true,
    overwrite: true
});

module.exports = sessionConfig;
