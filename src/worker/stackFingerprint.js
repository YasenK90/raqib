'use strict';

// ============================================================================
// Stack fingerprinting — what software is this site running?
// ----------------------------------------------------------------------------
// Extracted from data the check pipeline already captures: the response
// headers of the final hop and the rendered HTML. Zero extra requests.
//
// The profile is a versioned JSONB document (domains.stack_baseline), the
// dns_baseline pattern: written whole, compared whole, re-fingerprinted when
// the version is not understood. It feeds the stack-CVE matcher
// (src/lib/stackMatch.js) — the advisory says "wordpress 6.4.0-6.4.2",
// this module says "this site runs wordpress 6.4.1".
// ============================================================================

const FINGERPRINT_VERSION = 1;

/** Ordered strongest-first: a CMS whose own generator declares a version wins. */
const KNOWN_CMS = ['wordpress', 'drupal', 'joomla'];

/**
 * Version fragments found in script srcs, e.g. `?ver=6.4.2` after
 * wp-includes/js/... — the WordPress convention for asset cache-busting.
 */
const VER_IN_URL = /[?&]ver=([0-9]+(?:\.[0-9]+)*)/i;

/**
 * @param {string} src
 * @returns {{ slug: string, version: string|null }|null} plugin slug from a
 *   wp-content/plugins/<slug>/... path, with the cache-busted version if any
 */
function pluginFromSrc(src) {
    const match = /wp-content\/plugins\/([a-z0-9_-]+)\//i.exec(src);
    if (!match) return null;
    const ver = VER_IN_URL.exec(src);
    return { slug: match[1].toLowerCase(), version: ver ? ver[1] : null };
}

/**
 * First-party CMS version from generator metas: `<meta name="generator"
 * content="WordPress 6.4.2">` (core) or `content="WooCommerce 8.0"` —
 * WooCommerce ships its own generator on shop pages.
 *
 * @param {string[]} generators — every meta[name=generator] content value
 * @returns {{ cms: string, cmsVersion: string|null }|null}
 */
function cmsFromGenerators(generators) {
    for (const gen of generators) {
        const lower = gen.toLowerCase();
        for (const cms of KNOWN_CMS) {
            if (lower.includes(cms)) {
                const ver = /([0-9]+\.[0-9]+(\.[0-9]+)?)/.exec(gen);
                return { cms, cmsVersion: ver ? ver[1] : null };
            }
        }
    }
    // WooCommerce ships a generator without naming a CMS — it implies WP.
    for (const gen of generators) {
        const lower = gen.toLowerCase();
        if (lower.includes('woocommerce')) {
            const ver = /([0-9]+\.[0-9]+(\.[0-9]+)?)/.exec(gen);
            return { cms: 'wordpress', cmsVersion: null };
        }
    }
    return null;
}

/**
 * Build the stack profile from one captured page. Returns null when nothing
 * about the stack is recognisable — an unknown site has no profile, and
 * "no profile" must stay distinguishable from "profile checked, clean".
 *
 * @param {string} html — rendered page HTML (capturePage already returned it)
 * @param {Object} headers — response headers of the final hop
 * @param {{ scripts?: string[] }} [dom] — the DOM observation, if it succeeded
 * @returns {Object|null} the versioned stack profile
 */
function extractStackProfile(html, headers, dom) {
    const server = headers?.server || null;
    const poweredBy = headers?.['x-powered-by'] || null;

    const generators = [];
    const metaGen = /<meta[^>]+name=["']generator["'][^>]+content=["']([^"']+)["']/gi;
    let m;
    while ((m = metaGen.exec(html || '')) !== null) {
        generators.push(m[1]);
    }

    const srcs = [
        ...((dom && dom.scripts) || []),
        ...Array.from(
            matchAll(html || '', /<(?:script|link)[^>]+(?:src|href)=["']([^"']+)["']/gi)
        ),
    ];

    const pluginMap = new Map();
    let wpIncludeVersion = null;
    for (const src of srcs) {
        const plugin = pluginFromSrc(src);
        if (plugin) {
            // Prefer the most informative version seen for a slug.
            if (!pluginMap.has(plugin.slug) || (!pluginMap.get(plugin.slug).version && plugin.version)) {
                pluginMap.set(plugin.slug, plugin);
            }
            continue;
        }
        if (wpIncludeVersion === null) {
            const wp = /wp-includes\/[^"']*\?ver=([0-9]+(?:\.[0-9]+)*)/i.exec(src);
            if (wp) wpIncludeVersion = wp[1];
        }
    }

    const cmsMatch = cmsFromGenerators(generators);
    const isWordPress = cmsMatch?.cms === 'wordpress'
        || pluginMap.size > 0
        || wpIncludeVersion !== null
        || (html || '').includes('wp-content');

    let cms = cmsMatch?.cms || null;
    let cmsVersion = cmsMatch?.cmsVersion || null;
    if (!cmsMatch && isWordPress) {
        cms = 'wordpress';
        cmsVersion = wpIncludeVersion;
    }

    const plugins = [...pluginMap.values()];
    const anything = server || poweredBy || cms || plugins.length > 0;

    if (!anything) return null;

    return {
        fingerprintVersion: FINGERPRINT_VERSION,
        server: typeof server === 'string' ? server.slice(0, 120) : null,
        poweredBy: typeof poweredBy === 'string' ? poweredBy.slice(0, 120) : null,
        cms,
        cmsVersion,
        plugins,
        observedAt: new Date().toISOString(),
    };
}

/** Collect regex matches' first group across a string. */
function matchAll(str, regex) {
    const out = [];
    let m;
    while ((m = regex.exec(str)) !== null) {
        out.push(m[1]);
        if (out.length >= 500) break; // cap: fingerprinting, not crawling
    }
    return out;
}

/**
 * Equality ignoring observedAt — the only field that changes every check.
 *
 * @param {Object|null} a
 * @param {Object|null} b
 * @returns {boolean}
 */
function sameProfile(a, b) {
    if (!a || !b) return false;
    const strip = ({ fingerprintVersion, observedAt, ...rest }) => JSON.stringify(rest);
    return strip(a) === strip(b);
}

module.exports = { extractStackProfile, sameProfile, pluginFromSrc, cmsFromGenerators, FINGERPRINT_VERSION };
