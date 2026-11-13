'use strict';

const { isUUID, paginate } = require('../../src/lib/validate');

describe('isUUID', () => {
    it('accepts canonical UUIDs (any version, case-insensitive)', () => {
        expect(isUUID('11111111-1111-4111-8111-111111111111')).toBe(true);
        expect(isUUID('11111111-1111-4111-8111-111111111111'.toUpperCase())).toBe(true);
    });

    it('rejects malformed ids', () => {
        expect(isUUID('123')).toBe(false);
        expect(isUUID('not-a-uuid')).toBe(false);
        expect(isUUID(null)).toBe(false);
        expect(isUUID(undefined)).toBe(false);
    });
});

describe('paginate', () => {
    const req = (page, limit) => ({ query: { ...(page && { page }), ...(limit && { limit }) } });

    it('applies defaults', () => {
        const p = paginate({ query: {} });
        expect(p).toEqual({ page: 1, limit: 50, offset: 0 });
    });

    it('clamps page and limit (admin/billing drift fix)', () => {
        expect(paginate(req('99999', '9999')).limit).toBe(100);
        expect(paginate(req('0', '0')).page).toBe(1);
        expect(paginate(req('-5')).page).toBe(1);
        expect(paginate(req('abc')).page).toBe(1);
    });

    it('computes the offset', () => {
        expect(paginate(req('3', '50')).offset).toBe(100);
    });
});
