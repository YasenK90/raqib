'use strict';

const { logger } = require('../config/logger');

const log = logger.child({ component: 'i18n' });

const catalogs = {
    en: require('./catalogs/en'),
    ar: require('./catalogs/ar'),
};

const SUPPORTED_LOCALES = ['en', 'ar'];
const DEFAULT_LOCALE = 'en';

/**
 * Translate a flat dot-namespaced key.
 *
 * Never throws and never returns empty: a missing translation must not turn a
 * working endpoint into a 500, and an empty string would be an invisible bug.
 * A rendered key is ugly enough to get noticed and fixed.
 *
 * @param {string} key    e.g. 'errors.groups.fetchFailed'
 * @param {string} locale 'en' | 'ar'; anything else falls back to English
 * @param {Object} params values for {placeholder} interpolation
 * @returns {string}
 */
function t(key, locale = DEFAULT_LOCALE, params = {}) {
    const catalog = catalogs[locale] || catalogs[DEFAULT_LOCALE];

    let template = catalog[key];

    if (template === undefined && locale !== DEFAULT_LOCALE) {
        template = catalogs[DEFAULT_LOCALE][key];
    }

    if (template === undefined) {
        log.warn({ key, locale }, 'Missing translation key');
        return key;
    }

    return template.replace(/\{(\w+)\}/g, (match, name) =>
        params[name] !== undefined ? String(params[name]) : match
    );
}

module.exports = { t, SUPPORTED_LOCALES, DEFAULT_LOCALE };
