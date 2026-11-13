'use strict';

// ============================================================================
// Stack matching — which advisories apply to this site's stack profile?
// ----------------------------------------------------------------------------
// Pure: profile (src/worker/stackFingerprint.js) in, matches out. The match
// rules are the noise policy:
//
//   * A KEV match on a versioned product is an INCIDENT (CISA says it is
//     actively exploited — the one signal that pages people).
//   * A KEV match on a product with NO comparable version (the profile lacks
//     the version) is still an incident: actively exploited beats "maybe the
//     version is fine", and the details carry matchedVersion: null so the UI
//     can say so honestly.
//   * Non-KEV high/critical matches are ADVISORY-only — surfaced on the card
//     and in the PDF, never paged (the noise policy).
//   * Medium/low non-KEV matches are ignored entirely.
//
// Version comparison is numeric-dotted (1.2 < 1.10 < 2.0) — the CMS/plugin
// convention; no prerelease semantics.
// ============================================================================

const HIGH = new Set(['high', 'critical']);

/** @returns {number|null} */
function parseVersion(version) {
    if (typeof version !== 'string') return null;
    const parts = version.split('.').map(n => parseInt(n, 10));
    if (parts.length === 0 || parts.some(n => !Number.isFinite(n))) return null;
    while (parts.length < 3) parts.push(0);
    return (parts[0] * 1_000_000) + (parts[1] * 1_000) + parts[2];
}

/**
 * Is `version` >= introduced and < fixed? A missing bound is open-ended.
 * @param {string|null} version
 * @param {string|null} introduced
 * @param {string|null} fixed
 */
function versionInRange(version, introduced, fixed) {
    const v = parseVersion(version);
    if (v === null) return false;
    const lo = introduced ? parseVersion(introduced) : null;
    const hi = fixed ? parseVersion(fixed) : null;
    if (lo !== null && v < lo) return false;
    if (hi !== null && v >= hi) return false;
    return true;
}

/**
 * Profile → { product, version|null } list: cms (+ its version), each
 * detected plugin (slug + version), plus nginx/php/apache from the
 * Server/X-Powered-By strings (best-effort version extraction).
 *
 * @param {Object} profile — stack_baseline shape
 * @returns {Array<{product: string, version: string|null, kind: 'cms'|'plugin'|'server'}>}
 */
function profileProducts(profile) {
    if (!profile) return [];
    const out = [];
    if (profile.cms) {
        out.push({ product: profile.cms, version: profile.cmsVersion || null, kind: 'cms' });
    }
    for (const p of profile.plugins || []) {
        out.push({ product: p.slug, version: p.version || null, kind: 'plugin' });
    }
    const serverVersion = (profile.server || '').match(/\/([0-9][0-9.]*)/);
    const powered = (profile.poweredBy || '').match(/PHP\/([0-9][0-9.]*)/i);
    if (serverVersion) out.push({ product: 'server', version: serverVersion[1], kind: 'server' });
    if (powered) out.push({ product: 'php', version: powered[1], kind: 'server' });
    return out;
}

/**
 * Match advisories against a stack profile.
 *
 * @param {Object} profile — stack_baseline shape
 * @param {Array<Object>} advisories — rows: { cve_id, title, cvss, kev, products: [{product, versionIntroduced, versionFixed}] }
 * @returns {{ incidents: Array, advisories: Array }} incidents = KEV matches
 *   (page-worthy); advisories = non-KEV high/critical (card/PDF only)
 */
function matchAdvisories(profile, advisories) {
    const products = profileProducts(profile);
    const incidents = [];
    const advisory = [];

    for (const adv of advisories || []) {
        for (const ap of adv.products || []) {
            const hit = products.find(p =>
                p.product === String(ap.product).toLowerCase()
                && (ap.versionIntroduced === undefined
                    ? true
                    : versionInRange(p.version, ap.versionIntroduced, ap.versionFixed)));
            if (!hit) continue;

            const match = {
                cveId: adv.cve_id,
                title: adv.title || null,
                cvss: adv.cvss ?? null,
                kev: !!adv.kev,
                product: hit.product,
                matchedVersion: hit.version,
                kind: hit.kind,
            };
            if (adv.kev) incidents.push(match);
            else if (HIGH.has(String(adv.cvss_severity || '').toLowerCase())) advisory.push(match);
            break; // one match per advisory is enough
        }
    }

    return { incidents, advisories: advisory };
}

module.exports = { matchAdvisories, profileProducts, versionInRange, parseVersion };
