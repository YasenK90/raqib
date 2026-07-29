'use strict';

const { DEFAULT_LOCALE } = require('../i18n');

/**
 * Advertise the locale used to render this response.
 *
 * Lets the frontend confirm what the server actually used rather than assume
 * its own state matches. This global middleware runs before any router, so
 * req.locale is not yet resolved — it stamps the default. requireAuth
 * overwrites the header with the actor's real locale once it knows it.
 */
function contentLanguage(req, res, next) {
    res.setHeader('Content-Language', req.locale || DEFAULT_LOCALE);
    next();
}

module.exports = { contentLanguage };
