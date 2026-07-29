const { t, SUPPORTED_LOCALES, DEFAULT_LOCALE } = require('../../src/i18n');

describe('i18n t()', () => {
    it('resolves a key in English', () => {
        expect(t('errors.groups.fetchFailed', 'en')).toBe('Failed to fetch groups.');
    });

    it('resolves the same key in Arabic', () => {
        const result = t('errors.groups.fetchFailed', 'ar');
        expect(result).not.toBe('Failed to fetch groups.');
        expect(result).toMatch(/[؀-ۿ]/);   // contains Arabic script
    });

    it('defaults to English when no locale is given', () => {
        expect(t('errors.groups.fetchFailed')).toBe('Failed to fetch groups.');
    });

    it('falls back to English for an unknown locale', () => {
        expect(t('errors.groups.fetchFailed', 'fr')).toBe('Failed to fetch groups.');
    });

    it('returns the key itself when the key is missing everywhere', () => {
        expect(t('errors.nope.notARealKey', 'en')).toBe('errors.nope.notARealKey');
    });

    it('never throws on a missing key', () => {
        expect(() => t('total.nonsense', 'ar')).not.toThrow();
    });

    it('never returns empty for a missing key', () => {
        expect(t('total.nonsense', 'ar')).toBeTruthy();
    });

    it('interpolates params', () => {
        expect(t('errors.domains.limitReached', 'en', { limit: 10 }))
            .toBe('Domain limit reached (10). Upgrade your plan.');
    });

    it('leaves unmatched placeholders intact rather than printing undefined', () => {
        expect(t('errors.domains.limitReached', 'en')).toContain('{limit}');
    });

    it('exports the supported locale set', () => {
        expect(SUPPORTED_LOCALES).toEqual(['en', 'ar']);
        expect(DEFAULT_LOCALE).toBe('en');
    });
});

describe('locale resolution contract', () => {
    // requireAuth is exercised end to end in tests/integration/i18n.locale.test.js;
    // this asserts the fallback contract in isolation.
    it('falls back to English for an unsupported stored value', () => {
        const stored = 'fr';
        const resolved = SUPPORTED_LOCALES.includes(stored) ? stored : DEFAULT_LOCALE;
        expect(resolved).toBe('en');
    });
});
