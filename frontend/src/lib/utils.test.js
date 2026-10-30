import { describe, it, expect } from 'vitest';
import { safeRedirect, isCheckoutUrl } from './utils';

// The two guards that stand between a query parameter / server response and a
// navigation. They must fail closed: anything that is not an unambiguously
// in-app path falls back, and a checkout URL must be https before it is ever
// allowed near window.location.

describe('safeRedirect', () => {
    it('passes plain in-app paths through', () => {
        expect(safeRedirect('/team')).toBe('/team');
        expect(safeRedirect('/domains/abc?tab=settings')).toBe('/domains/abc?tab=settings');
    });

    it('falls back on protocol-relative and scheme-smuggled values', () => {
        expect(safeRedirect('//evil.com')).toBe('/dashboard');
        expect(safeRedirect('/\\evil.com')).toBe('/dashboard');
        expect(safeRedirect('https://evil.com')).toBe('/dashboard');
        expect(safeRedirect('javascript:alert(1)')).toBe('/dashboard');
    });

    it('falls back on non-strings and honours a custom fallback', () => {
        expect(safeRedirect(null, '/login')).toBe('/login');
        expect(safeRedirect(undefined, '/login')).toBe('/login');
        expect(safeRedirect(42, '/login')).toBe('/login');
    });
});

describe('isCheckoutUrl', () => {
    it('accepts https URLs', () => {
        expect(isCheckoutUrl('https://checkout.tap.company/charge/123')).toBe(true);
    });

    it('rejects http, javascript and garbage', () => {
        expect(isCheckoutUrl('http://checkout.tap.company/charge/123')).toBe(false);
        expect(isCheckoutUrl('javascript:alert(1)')).toBe(false);
        expect(isCheckoutUrl('not a url')).toBe(false);
        expect(isCheckoutUrl(null)).toBe(false);
    });
});
