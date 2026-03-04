const { isBlockedIP, isBlockedIPv4, isBlockedIPv6, validateTargetUrl } = require('../../src/worker/ssrf');
const dns = require('dns');

jest.mock('dns', () => ({
    resolve4: jest.fn(),
    resolve6: jest.fn()
}));

describe('SSRF Validator', () => {
    beforeEach(() => {
        jest.clearAllMocks();
    });

    describe('isBlockedIPv4', () => {
        it('blocks loopback', () => {
            expect(isBlockedIPv4('127.0.0.1')).toBe(true);
            expect(isBlockedIPv4('127.1.2.3')).toBe(true);
        });

        it('blocks private RFC1918', () => {
            expect(isBlockedIPv4('10.0.0.1')).toBe(true);
            expect(isBlockedIPv4('172.16.0.1')).toBe(true);
            expect(isBlockedIPv4('172.31.255.255')).toBe(true);
            expect(isBlockedIPv4('192.168.1.1')).toBe(true);
        });

        it('blocks link-local', () => {
            expect(isBlockedIPv4('169.254.169.254')).toBe(true); // AWS Metadata
        });

        it('allows public IPs', () => {
            expect(isBlockedIPv4('8.8.8.8')).toBe(false);
            expect(isBlockedIPv4('1.1.1.1')).toBe(false);
            expect(isBlockedIPv4('142.250.190.46')).toBe(false); // Google
        });
    });

    describe('isBlockedIPv6', () => {
        it('blocks loopback', () => {
            expect(isBlockedIPv6('::1')).toBe(true);
        });

        it('blocks unique local', () => {
            expect(isBlockedIPv6('fc00::1')).toBe(true);
            expect(isBlockedIPv6('fd00::1')).toBe(true);
        });

        it('allows public IPv6', () => {
            expect(isBlockedIPv6('2606:4700:4700::1111')).toBe(false); // Cloudflare
        });
    });

    describe('isBlockedIP', () => {
        it('identifies IPv4 correctly', () => {
            expect(isBlockedIP('169.254.1.1')).toBe(true);
            expect(isBlockedIP('8.8.8.8')).toBe(false);
        });

        it('identifies IPv6 correctly', () => {
            expect(isBlockedIP('::1')).toBe(true);
            expect(isBlockedIP('2606:4700:4700::1111')).toBe(false);
        });

        it('blocks invalid IPs by default', () => {
            expect(isBlockedIP('not-an-ip')).toBe(true);
        });
    });

    describe('validateTargetUrl', () => {
        it('allows valid domains that resolve to public IPs', async () => {
            dns.resolve4.mockImplementation((hostname, cb) => cb(null, ['8.8.8.8']));
            dns.resolve6.mockImplementation((hostname, cb) => cb(new Error('ENOTFOUND'), null));

            await expect(validateTargetUrl('https://example.com')).resolves.toBe('example.com');
        });

        it('blocks domains that resolve to private IPs', async () => {
            dns.resolve4.mockImplementation((hostname, cb) => cb(null, ['10.0.0.1']));
            dns.resolve6.mockImplementation((hostname, cb) => cb(new Error('ENOTFOUND'), null));

            await expect(validateTargetUrl('https://internal.company.com')).rejects.toThrow('SSRF blocked');
        });

        it('blocks domains that resolve to multiple IPs where one is private', async () => {
            dns.resolve4.mockImplementation((hostname, cb) => cb(null, ['8.8.8.8', '169.254.169.254']));
            dns.resolve6.mockImplementation((hostname, cb) => cb(new Error('ENOTFOUND'), null));

            await expect(validateTargetUrl('https://mixed.com')).rejects.toThrow('SSRF blocked');
        });

        it('blocks direct private IP in URL', async () => {
            await expect(validateTargetUrl('http://169.254.169.254/latest/meta-data/')).rejects.toThrow('SSRF blocked');
            expect(dns.resolve4).not.toHaveBeenCalled();
        });

        it('throws on invalid URL', async () => {
            await expect(validateTargetUrl('not_a_url')).rejects.toThrow('Invalid URL');
        });

        it('throws on DNS resolution failure', async () => {
            dns.resolve4.mockImplementation((hostname, cb) => cb(new Error('ENOTFOUND'), null));
            dns.resolve6.mockImplementation((hostname, cb) => cb(new Error('ENOTFOUND'), null));

            await expect(validateTargetUrl('https://nonexistent.domain.test')).rejects.toThrow('DNS resolution failed');
        });
    });
});
