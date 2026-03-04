'use strict';

const cookieSession = require('cookie-session');

/**
 * Secure cookie-session middleware configuration.
 * HttpOnly — prevents JS access to cookies (XSS mitigation)
 * Secure   — cookies only sent over HTTPS
 * SameSite — strict prevents CSRF via cross-origin requests
 */
const sessionConfig = cookieSession({
    name: '__session',
    secret: process.env.SESSION_SECRET,
    maxAge: 24 * 60 * 60 * 1000,    // 24 hours
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    signed: true,
    overwrite: true
});

module.exports = sessionConfig;
