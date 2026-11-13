'use strict';

// ============================================================================
// Stack fingerprinting
// ----------------------------------------------------------------------------
// Zero-extra-request extraction: headers + rendered HTML the pipeline already
// holds. Pinned: WordPress detection through every channel (generator meta,
// plugin slugs, wp-includes ?ver), server/php headers, and the honesty rule —
// an unrecognisable site has NO profile, not an empty one.
// ============================================================================

const { extractStackProfile, sameProfile, pluginFromSrc } = require('../../src/worker/stackFingerprint');

const WP_HTML = `
<meta name="generator" content="WordPress 6.4.2">
<script src="https://site.example/wp-includes/js/jquery/jquery.min.js?ver=3.7.1"></script>
<script src="https://site.example/wp-content/plugins/contact-form-7/js/scripts.js?ver=5.8.4"></script>
<script src="https://site.example/wp-content/plugins/woocommerce/assets/js/frontend.js?ver=8.0.0"></script>
<link rel="stylesheet" href="https://site.example/wp-content/plugins/elementor/assets/css/main.min.css?ver=3.18.0">
`;

describe('extractStackProfile', () => {
    it('profiles a WordPress site: CMS + version, plugins with ?ver= versions', () => {
        const profile = extractStackProfile(WP_HTML, { server: 'nginx/1.24.0' });

        expect(profile).not.toBeNull();
        expect(profile.cms).toBe('wordpress');
        expect(profile.cmsVersion).toBe('6.4.2');
        expect(profile.server).toBe('nginx/1.24.0');
        const slugs = profile.plugins.map(p => p.slug);
        expect(slugs).toEqual(expect.arrayContaining(['contact-form-7', 'woocommerce', 'elementor']));
        expect(profile.plugins.find(p => p.slug === 'contact-form-7').version).toBe('5.8.4');
    });

    it('reads X-Powered-By (PHP) and keeps it on the profile', () => {
        const profile = extractStackProfile('<html></html>', { 'x-powered-by': 'PHP/8.2.7' });
        expect(profile.poweredBy).toBe('PHP/8.2.7');
    });

    it('an unrecognisable site has NO profile (distinguishable from "checked, clean")', () => {
        expect(extractStackProfile('<html><body>hello</body></html>', {})).toBeNull();
        expect(extractStackProfile('', {})).toBeNull();
    });

    it('WordPress via plugins even without a generator meta', () => {
        const html = '<script src="https://site.example/wp-content/plugins/akismet/js/script.js"></script>';
        const profile = extractStackProfile(html, {});
        expect(profile.cms).toBe('wordpress');
        expect(profile.cmsVersion).toBeNull(); // no ?ver anywhere — honest null
        expect(profile.plugins).toEqual([{ slug: 'akismet', version: null }]);
    });

    it('wp-includes ?ver= carries the WP version when the generator is absent', () => {
        const html = '<script src="https://site.example/wp-includes/js/script.min.js?ver=6.3.1"></script>';
        expect(extractStackProfile(html, {}).cmsVersion).toBe('6.3.1');
    });

    it('caps collection — a page with thousands of links does not stall the check', () => {
        const many = Array.from({ length: 600 }, (_, i) =>
            `<link href="https://site.example/a${i}/"><meta name="generator" content="WordPress 6.4">`).join('');
        const profile = extractStackProfile(many, {});
        expect(profile.cms).toBe('wordpress');
    });

    it('sameProfile ignores observedAt; a version change is a change', () => {
        const a = { cms: 'wordpress', cmsVersion: '6.4.1', plugins: [], observedAt: '2026-11-13T10:00:00Z' };
        const b = { cms: 'wordpress', cmsVersion: '6.4.1', plugins: [], observedAt: '2026-11-13T11:00:00Z' };
        const c = { cms: 'wordpress', cmsVersion: '6.4.2', plugins: [], observedAt: '2026-11-13T11:00:00Z' };
        expect(sameProfile(a, b)).toBe(true);
        expect(sameProfile(a, c)).toBe(false);
        expect(sameProfile(null, a)).toBe(false);
    });

    it('pluginFromSrc is case-insensitive and lowercases slugs', () => {
        expect(pluginFromSrc('https://s.example/wp-content/plugins/Contact-Form-7/js.js?ver=1.2')).toEqual({
            slug: 'contact-form-7', version: '1.2',
        });
        expect(pluginFromSrc('https://s.example/wp-includes/js.js')).toBeNull();
    });
});
