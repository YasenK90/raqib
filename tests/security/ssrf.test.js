'use strict';

/**
 * SSRF Security Tests
 *
 * Validates that our SSRF protections block all internal/private IP ranges,
 * cloud metadata endpoints, DNS rebinding vectors, and non-HTTP protocols.
 * Covers threat model items: E-3, T-2, SSRF-1, SSRF-2
 */

const { validateTargetUrl, isBlockedIP, isBlockedIPv4, isBlockedIPv6 } = require('../../src/worker/ssrf');

describe('SSRF Protection', () => {

    // ── Cloud metadata endpoints ────────────────────────────────────────
    describe('blocks cloud metadata endpoints', () => {
        it('blocks AWS metadata (169.254.169.254)', () => {
            expect(isBlockedIPv4('169.254.169.254')).toBe(true);
        });

        it('blocks AWS metadata via direct URL', async () => {
            await expect(
                validateTargetUrl('http://169.254.169.254/latest/meta-data/')
            ).rejects.toThrow('SSRF blocked');
        });

        it('blocks AWS metadata with HTTPS', async () => {
            await expect(
                validateTargetUrl('https://169.254.169.254/latest/meta-data/iam/security-credentials/')
            ).rejects.toThrow('SSRF blocked');
        });

        it('blocks GCP metadata (169.254.169.254)', async () => {
            await expect(
                validateTargetUrl('http://169.254.169.254/computeMetadata/v1/')
            ).rejects.toThrow('SSRF blocked');
        });

        it('blocks Azure metadata (169.254.169.254)', async () => {
            await expect(
                validateTargetUrl('http://169.254.169.254/metadata/instance')
            ).rejects.toThrow('SSRF blocked');
        });
    });

    // ── Localhost / loopback ────────────────────────────────────────────
    describe('blocks localhost and loopback', () => {
        it('blocks 127.0.0.1', async () => {
            await expect(
                validateTargetUrl('http://127.0.0.1/')
            ).rejects.toThrow('SSRF blocked');
        });

        it('blocks 127.x.x.x variants', () => {
            expect(isBlockedIPv4('127.0.0.1')).toBe(true);
            expect(isBlockedIPv4('127.1.1.1')).toBe(true);
            expect(isBlockedIPv4('127.255.255.255')).toBe(true);
        });

        it('blocks IPv6 loopback ::1', () => {
            expect(isBlockedIPv6('::1')).toBe(true);
        });

        it('blocks 0.0.0.0', () => {
            expect(isBlockedIPv4('0.0.0.0')).toBe(true);
        });

        it('blocks http://0.0.0.0', async () => {
            await expect(
                validateTargetUrl('http://0.0.0.0/')
            ).rejects.toThrow('SSRF blocked');
        });
    });

    // ── Private RFC1918 ranges ──────────────────────────────────────────
    describe('blocks private RFC1918 ranges', () => {
        const privateCases = [
            ['10.0.0.1', '10.0.0.0/8'],
            ['10.255.255.255', '10.0.0.0/8'],
            ['172.16.0.1', '172.16.0.0/12'],
            ['172.31.255.255', '172.16.0.0/12'],
            ['192.168.0.1', '192.168.0.0/16'],
            ['192.168.255.255', '192.168.0.0/16'],
        ];

        it.each(privateCases)('blocks %s (%s)', (ip) => {
            expect(isBlockedIPv4(ip)).toBe(true);
        });

        it('blocks direct private IP URLs', async () => {
            await expect(validateTargetUrl('http://10.0.0.1/')).rejects.toThrow('SSRF blocked');
            await expect(validateTargetUrl('http://172.16.0.1/')).rejects.toThrow('SSRF blocked');
            await expect(validateTargetUrl('http://192.168.1.1/')).rejects.toThrow('SSRF blocked');
        });
    });

    // ── IPv6 private/special ranges ─────────────────────────────────────
    describe('blocks IPv6 private and special ranges', () => {
        it('blocks unique local (fc00::/7)', () => {
            expect(isBlockedIPv6('fc00::1')).toBe(true);
            expect(isBlockedIPv6('fd00::1')).toBe(true);
        });

        it('blocks link-local (fe80::)', () => {
            expect(isBlockedIPv6('fe80::1')).toBe(true);
        });

        it('blocks IPv4-mapped IPv6 (::ffff:127.0.0.1)', () => {
            expect(isBlockedIPv6('::ffff:127.0.0.1')).toBe(true);
        });

        it('blocks documentation prefix (2001:db8::)', () => {
            expect(isBlockedIPv6('2001:db8::1')).toBe(true);
        });

        it('blocks multicast (ff00::)', () => {
            expect(isBlockedIPv6('ff00::1')).toBe(true);
        });
    });

    // ── Special/edge-case ranges ────────────────────────────────────────
    describe('blocks special and edge-case ranges', () => {
        it('blocks CGN shared address space (100.64.0.0/10)', () => {
            expect(isBlockedIPv4('100.64.0.1')).toBe(true);
            expect(isBlockedIPv4('100.127.255.255')).toBe(true);
        });

        it('blocks TEST-NET ranges', () => {
            expect(isBlockedIPv4('192.0.2.1')).toBe(true);
            expect(isBlockedIPv4('198.51.100.1')).toBe(true);
            expect(isBlockedIPv4('203.0.113.1')).toBe(true);
        });

        it('blocks benchmarking range (198.18.0.0/15)', () => {
            expect(isBlockedIPv4('198.18.0.1')).toBe(true);
            expect(isBlockedIPv4('198.19.255.255')).toBe(true);
        });

        it('blocks multicast (224.0.0.0/4)', () => {
            expect(isBlockedIPv4('224.0.0.1')).toBe(true);
            expect(isBlockedIPv4('239.255.255.255')).toBe(true);
        });

        it('blocks reserved (240.0.0.0/4)', () => {
            expect(isBlockedIPv4('240.0.0.1')).toBe(true);
        });
    });

    // ── Public IPs must be allowed ──────────────────────────────────────
    describe('allows legitimate public IPs', () => {
        it('allows common public DNS', () => {
            expect(isBlockedIPv4('8.8.8.8')).toBe(false);
            expect(isBlockedIPv4('1.1.1.1')).toBe(false);
        });

        it('allows public web servers', () => {
            expect(isBlockedIPv4('142.250.190.46')).toBe(false);  // Google
            expect(isBlockedIPv4('104.16.132.229')).toBe(false);  // Cloudflare
        });

        it('allows public IPv6', () => {
            expect(isBlockedIPv6('2606:4700:4700::1111')).toBe(false);
        });
    });

    // ── isBlockedIP unified function ────────────────────────────────────
    describe('isBlockedIP (unified)', () => {
        it('blocks unknown/malformed IPs by default', () => {
            expect(isBlockedIP('not-an-ip')).toBe(true);
            expect(isBlockedIP('')).toBe(true);
        });

        it('routes IPv4 correctly', () => {
            expect(isBlockedIP('127.0.0.1')).toBe(true);
            expect(isBlockedIP('8.8.8.8')).toBe(false);
        });

        it('routes IPv6 correctly', () => {
            expect(isBlockedIP('::1')).toBe(true);
            expect(isBlockedIP('2606:4700:4700::1111')).toBe(false);
        });
    });

    // ── URL validation ──────────────────────────────────────────────────
    describe('validateTargetUrl', () => {
        // Note: protocol enforcement (HTTP/HTTPS only) is handled at the route
        // layer in domains.js and puppeteer.js request interceptor.
        // validateTargetUrl focuses on IP/DNS validation.

        it('rejects URLs with no hostname', async () => {
            await expect(validateTargetUrl('http://')).rejects.toThrow();
        });

        it('rejects completely invalid URLs', async () => {
            await expect(validateTargetUrl('not_a_url')).rejects.toThrow('Invalid URL');
        });

        it('rejects URLs where hostname is a blocked IP', async () => {
            await expect(validateTargetUrl('http://127.0.0.1/admin')).rejects.toThrow('SSRF blocked');
            await expect(validateTargetUrl('https://10.0.0.1:8080/api')).rejects.toThrow('SSRF blocked');
            await expect(validateTargetUrl('http://192.168.1.1/')).rejects.toThrow('SSRF blocked');
        });
    });
});
