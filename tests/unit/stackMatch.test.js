'use strict';

// ============================================================================
// Stack matching — the noise policy as code
// ----------------------------------------------------------------------------
// KEV matches are incidents (actively exploited = pages people, even when the
// profile lacks the version); non-KEV high/critical is advisory-only; below
// high is ignored. Version comparison is numeric-dotted (1.2 < 1.10 < 2.0).
// ============================================================================

const { matchAdvisories, versionInRange, profileProducts } = require('../../src/lib/stackMatch');

const PROFILE = {
    cms: 'wordpress',
    cmsVersion: '6.4.1',
    plugins: [{ slug: 'contact-form-7', version: '5.8.4' }, { slug: 'akismet', version: null }],
    server: 'nginx/1.24.0',
    poweredBy: 'PHP/8.2.7',
};

describe('versionInRange', () => {
    it('numeric-dotted ordering: 1.2 < 1.10 < 2.0 (fixed is exclusive)', () => {
        expect(versionInRange('1.9', '1.2', '1.10')).toBe(true);
        expect(versionInRange('1.9.5', '1.2', '1.10')).toBe(true);
        // The fixed version is EXCLUSIVE — upgrading to it clears the match.
        expect(versionInRange('1.10', '1.2', '1.10')).toBe(false);
        expect(versionInRange('1.11', '1.2', '1.10')).toBe(false);
        expect(versionInRange('2.0', '1.2', '1.10')).toBe(false);
    });

    it('open-ended bounds', () => {
        expect(versionInRange('99.0', '1.2', null)).toBe(true);
        expect(versionInRange('1.0', null, '1.5')).toBe(true);
    });

    it('a missing profile version never matches a range (no honest data = no claim)', () => {
        expect(versionInRange(null, '1.0', '2.0')).toBe(false);
    });
});

describe('profileProducts', () => {
    it('extracts cms, plugins, and server/php versions', () => {
        const products = profileProducts(PROFILE);
        expect(products).toEqual(expect.arrayContaining([
            { product: 'wordpress', version: '6.4.1', kind: 'cms' },
            { product: 'contact-form-7', version: '5.8.4', kind: 'plugin' },
            { product: 'akismet', version: null, kind: 'plugin' },
            { product: 'php', version: '8.2.7', kind: 'server' },
        ]));
    });
});

describe('matchAdvisories', () => {
    const advisories = [
        // KEV with a version range — matches 6.4.1, would NOT match 6.5.0
        { cve_id: 'CVE-2026-0001', title: 'WP core RCE', cvss: 9.8, kev: true,
          products: [{ product: 'wordpress', versionIntroduced: '6.4.0', versionFixed: '6.5.0' }] },
        // Non-KEV high — advisory tier only
        { cve_id: 'CVE-2026-0002', title: 'CF7 XSS', cvss: 7.5, cvss_severity: 'high', kev: false,
          products: [{ product: 'contact-form-7', versionIntroduced: '5.0', versionFixed: '5.9' }] },
        // Non-KEV medium — ignored entirely
        { cve_id: 'CVE-2026-0003', title: 'Minor', cvss: 4.0, cvss_severity: 'medium', kev: false,
          products: [{ product: 'wordpress' }] },
        // KEV with no version info — matches any version of the product
        { cve_id: 'CVE-2026-0004', title: 'CF7 actively exploited', cvss: 8.0, kev: true,
          products: [{ product: 'contact-form-7' }] },
    ];

    it('a KEV match on a versioned product is an incident with the matched version', () => {
        const { incidents } = matchAdvisories(PROFILE, advisories);
        expect(incidents).toHaveLength(2);
        expect(incidents[0]).toMatchObject({
            cveId: 'CVE-2026-0001', product: 'wordpress', matchedVersion: '6.4.1',
        });
    });

    it('a KEV match on a versionless product still incidents (matchedVersion null)', () => {
        const { incidents } = matchAdvisories(PROFILE, advisories);
        expect(incidents.some(i => i.cveId === 'CVE-2026-0004' && i.matchedVersion === '5.8.4')).toBe(true);
    });

    it('a non-KEV high match lands in the advisory tier, never as an incident', () => {
        const { incidents, advisories: advisoryTier } = matchAdvisories(PROFILE, advisories);
        expect(incidents.some(i => i.cveId === 'CVE-2026-0002')).toBe(false);
        expect(advisoryTier.some(a => a.cveId === 'CVE-2026-0002')).toBe(true);
    });

    it('a non-KEV medium match is ignored entirely', () => {
        const { advisories: advisoryTier } = matchAdvisories(PROFILE, advisories);
        expect(advisoryTier.some(a => a.cveId === 'CVE-2026-0003')).toBe(false);
    });

    it('an upgraded version escapes the incident: 6.5.0 no longer matches', () => {
        const upgraded = { ...PROFILE, cmsVersion: '6.5.0' };
        const { incidents } = matchAdvisories(upgraded, advisories);
        expect(incidents.some(i => i.cveId === 'CVE-2026-0001')).toBe(false);
    });

    it('a null profile matches nothing', () => {
        const { incidents, advisories: advisoryTier } = matchAdvisories(null, advisories);
        expect(incidents).toHaveLength(0);
        expect(advisoryTier).toHaveLength(0);
    });
});
