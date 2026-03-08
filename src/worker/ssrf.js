'use strict';

const dns = require('dns');
const { promisify } = require('util');
const net = require('net');

const dnsResolver = new dns.Resolver();
dnsResolver.setServers(dns.getServers());
const dnsResolve4 = promisify(dnsResolver.resolve4.bind(dnsResolver));
const dnsResolve6 = promisify(dnsResolver.resolve6.bind(dnsResolver));

const DNS_TIMEOUT_MS = 5000;

// ============================================================================
// SSRF BLACKLIST — Prevents Server-Side Request Forgery
// Blocks all private, loopback, link-local, and metadata IP ranges.
// ============================================================================

/**
 * IPv4 CIDR ranges that MUST be blocked.
 * Each entry: [networkBytes, maskBits]
 */
const BLOCKED_IPV4_CIDRS = [
    // Loopback
    { network: '127.0.0.0', mask: 8 },
    // Private RFC1918
    { network: '10.0.0.0', mask: 8 },
    { network: '172.16.0.0', mask: 12 },
    { network: '192.168.0.0', mask: 16 },
    // Link-local
    { network: '169.254.0.0', mask: 16 },
    // Current network
    { network: '0.0.0.0', mask: 8 },
    // Shared address space (CGN)
    { network: '100.64.0.0', mask: 10 },
    // IETF Protocol Assignments
    { network: '192.0.0.0', mask: 24 },
    // TEST-NET ranges
    { network: '192.0.2.0', mask: 24 },
    { network: '198.51.100.0', mask: 24 },
    { network: '203.0.113.0', mask: 24 },
    // Benchmarking
    { network: '198.18.0.0', mask: 15 },
    // Multicast & Reserved
    { network: '224.0.0.0', mask: 4 },
    { network: '240.0.0.0', mask: 4 }
];

/**
 * Blocked IPv6 prefixes (checked via string prefix match after expansion).
 */
const BLOCKED_IPV6_PREFIXES = [
    '::1',             // Loopback
    'fc00:',           // Unique local (fc00::/7)
    'fd00:',           // Unique local (fc00::/7)
    'fe80:',           // Link-local
    '::ffff:',         // IPv4-mapped IPv6
    '::ffff:0:',       // IPv4-translated
    '100::',           // Discard prefix
    '2001:db8:',       // Documentation
    'ff00:'            // Multicast
];

/**
 * Convert dotted-quad IPv4 string to a 32-bit integer.
 */
function ipv4ToInt(ip) {
    const parts = ip.split('.').map(Number);
    return ((parts[0] << 24) | (parts[1] << 16) | (parts[2] << 8) | parts[3]) >>> 0;
}

/**
 * Check if an IPv4 address falls within any blocked CIDR range.
 */
function isBlockedIPv4(ip) {
    if (ip === '0.0.0.0') return true;

    const ipInt = ipv4ToInt(ip);

    for (const { network, mask } of BLOCKED_IPV4_CIDRS) {
        const netInt = ipv4ToInt(network);
        const maskBits = (0xFFFFFFFF << (32 - mask)) >>> 0;

        if ((ipInt & maskBits) === (netInt & maskBits)) {
            return true;
        }
    }

    return false;
}

/**
 * Check if an IPv6 address matches any blocked prefix.
 */
function isBlockedIPv6(ip) {
    const normalised = ip.toLowerCase();
    return BLOCKED_IPV6_PREFIXES.some(prefix => normalised.startsWith(prefix));
}

/**
 * Check if an IP (v4 or v6) is in a blocked range.
 */
function isBlockedIP(ip) {
    if (net.isIPv4(ip)) return isBlockedIPv4(ip);
    if (net.isIPv6(ip)) return isBlockedIPv6(ip);
    return true;   // Unknown format → block by default
}

/**
 * Validate a URL's domain by resolving it to IP addresses
 * and checking them against the SSRF blacklist.
 *
 * Returns the validated hostname AND resolved IPs so callers can
 * pin the connection to the same addresses (prevents DNS rebinding).
 *
 * @param {string} urlString — The target URL to validate
 * @throws {Error} if the URL resolves to a blocked IP range
 * @returns {Promise<{ hostname: string, resolvedIPs: string[] }>}
 */
async function validateTargetUrl(urlString) {
    let hostname;

    try {
        const parsed = new URL(urlString);
        hostname = parsed.hostname;

        if (!hostname) {
            throw new Error('URL has no hostname.');
        }

        // Block direct IP addresses
        if (net.isIP(hostname)) {
            if (isBlockedIP(hostname)) {
                throw new Error(`SSRF blocked: direct IP ${hostname} is in a restricted range.`);
            }
            return { hostname, resolvedIPs: [hostname] };
        }
    } catch (err) {
        if (err.message.startsWith('SSRF')) throw err;
        throw new Error(`Invalid URL: ${err.message}`);
    }

    // Resolve DNS with timeout and check ALL returned addresses
    const ips = [];

    const withTimeout = (promise) =>
        Promise.race([
            promise,
            new Promise((_, reject) =>
                setTimeout(() => reject(new Error('DNS resolution timed out')), DNS_TIMEOUT_MS)
            )
        ]);

    try {
        const ipv4s = await withTimeout(dnsResolve4(hostname));
        ips.push(...ipv4s);
    } catch (err) {
        if (err.message === 'DNS resolution timed out') throw err;
        // No A records — not necessarily an error
    }

    try {
        const ipv6s = await withTimeout(dnsResolve6(hostname));
        ips.push(...ipv6s);
    } catch (err) {
        if (err.message === 'DNS resolution timed out') throw err;
        // No AAAA records
    }

    if (ips.length === 0) {
        throw new Error(`DNS resolution failed: no records for ${hostname}`);
    }

    for (const ip of ips) {
        if (isBlockedIP(ip)) {
            throw new Error(
                `SSRF blocked: ${hostname} resolves to ${ip} which is in a restricted range.`
            );
        }
    }

    return { hostname, resolvedIPs: ips };
}

module.exports = { validateTargetUrl, isBlockedIP, isBlockedIPv4, isBlockedIPv6 };
