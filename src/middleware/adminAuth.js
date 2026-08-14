'use strict';

const { t } = require('../i18n');

/**
 * Admin authorization middleware.
 * Checks if the authenticated user's email is in the ADMIN_EMAILS env var.
 * Must be used AFTER requireAuth middleware.
 */
function requireAdmin(req, res, next) {
    const adminEmails = (process.env.ADMIN_EMAILS || '')
        .split(',')
        .map(e => e.trim().toLowerCase())
        .filter(Boolean);

    if (!req.user || !req.user.email) {
        return res.status(401).json({
            error: 'Unauthorized',
            message: t('errors.auth.missingToken', req.locale)
        });
    }

    const userEmail = req.user.email.toLowerCase();

    if (!adminEmails.includes(userEmail)) {
        return res.status(403).json({
            error: 'Forbidden',
            message: t('errors.auth.adminOnly', req.locale)
        });
    }

    req.isAdmin = true;
    next();
}

module.exports = { requireAdmin };
