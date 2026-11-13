'use strict';

// ============================================================================
// Custom-domain verification — DNS-based ownership proof
// ----------------------------------------------------------------------------
// A status page can be served from the agency's own hostname. Ownership is
// proven by DNS before Caddy will issue a certificate for it: either a CNAME
// pointing at the Sentinel app host, or a TXT record
// (_sentinel-verify.<domain>) carrying the page's verification token.
//
// Both checks are read-only DNS lookups through the OS resolver — the same
// discipline as the SSRF/WHOIS resolvers. NXDOMAIN/absence returns
// { verified: false } rather than throwing: "not verified yet" is the normal
// state while the operator is still adding records.
// ============================================================================

const dns = require('dns');
const { promisify } = require('util');

const resolver = new dns.Resolver();
resolver.setServers(dns.getServers());
const resolveCname = promisify(resolver.resolveCname.bind(resolver));
const resolveTxt = promisify(resolver.resolveTxt.bind(resolver));

const DNS_TIMEOUT_MS = 5000;

/**
 * @param {Promise<*>} promise
 * @param {number} ms
 * @param {string} label
 * @returns {Promise<*>}
 */
function withTimeout(promise, ms, label) {
    /** @type {NodeJS.Timeout|undefined} */
    let timer;
    const timeout = new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} timed out`)), ms);
    });
    // Clear the timer whichever side settles first — otherwise every lookup
    // leaves a live 5s handle behind (test runs warn about open handles, and
    // a verify-heavy API process accumulates them for nothing).
    return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/**
 * Verify domain ownership for a status page.
 *
 * @param {Object} args
 * @param {string} args.domain — the custom domain (lowercased, no scheme)
 * @param {string} args.appHost — the Sentinel app hostname CNAMEs point at
 * @param {string} args.token — the page's custom_domain_token (exact TXT value)
 * @returns {Promise<{verified: boolean, method: 'cname'|'txt'|null, error?: string}>}
 */
async function verifyDomainOwnership({ domain, appHost, token }) {
    try {
        const cnames = await withTimeout(resolveCname(domain), DNS_TIMEOUT_MS, 'CNAME');
        if ((cnames || []).some(/** @param {string} c */ (c) => c.toLowerCase() === appHost.toLowerCase())) {
            return { verified: true, method: 'cname' };
        }
    } catch {
        // No CNAME — fall through to TXT.
    }

    try {
        const txts = await withTimeout(resolveTxt(`_sentinel-verify.${domain}`), DNS_TIMEOUT_MS, 'TXT');
        const flat = (txts || []).flat().map(/** @param {string} t */ (t) => t.trim().toLowerCase());
        if (flat.includes(`sentinel-verify=${String(token).toLowerCase()}`)) {
            return { verified: true, method: 'txt' };
        }
    } catch {
        // No TXT either.
    }

    return { verified: false, method: null };
}

module.exports = { verifyDomainOwnership };
