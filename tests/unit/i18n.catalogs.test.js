'use strict';

/**
 * Backend catalog parity.
 *
 * Mirrors the frontend's catalogs.test.js. The failure modes these catch are all
 * silent: a key present only in English falls back and looks fine to an English
 * reviewer while Arabic users keep seeing English; a dropped {placeholder}
 * renders a literal brace to a customer; an invented one renders nothing.
 */

const en = require('../../src/i18n/catalogs/en');
const ar = require('../../src/i18n/catalogs/ar');

const placeholders = (s) => (s.match(/\{(\w+)\}/g) || []).sort().join(',');

describe('backend catalogs', () => {
    it('covers every English key in Arabic', () => {
        const missing = Object.keys(en).filter((k) => !(k in ar));
        expect(missing).toEqual([]);
    });

    it('has no Arabic keys the English catalog does not define', () => {
        // An orphan means a rename landed in one file only, so t() silently
        // serves the English fallback for a key nobody maintains.
        const orphans = Object.keys(ar).filter((k) => !(k in en));
        expect(orphans).toEqual([]);
    });

    it('keeps interpolation placeholders identical across locales', () => {
        const mismatched = Object.keys(en)
            .filter((k) => placeholders(en[k]) !== placeholders(ar[k]))
            .map((k) => `${k}: en(${placeholders(en[k])}) vs ar(${placeholders(ar[k])})`);
        expect(mismatched).toEqual([]);
    });

    it('uses only known namespaces', () => {
        const allowed = /^(errors|alerts|messages)\./;
        expect(Object.keys(en).filter((k) => !allowed.test(k))).toEqual([]);
    });

    it('has no empty values', () => {
        const empty = [...Object.entries(en), ...Object.entries(ar)]
            .filter(([, v]) => typeof v !== 'string' || v.trim() === '')
            .map(([k]) => k);
        expect(empty).toEqual([]);
    });

    it('actually translates — Arabic values are not copied English', () => {
        // A handful of values legitimately match: the subject line is pure
        // punctuation and placeholders. Everything else must differ, or it is an
        // untranslated stub that no parity check would otherwise catch.
        const allowedIdentical = new Set(['alerts.email.subject']);
        const copied = Object.keys(en).filter(
            (k) => !allowedIdentical.has(k) && en[k] === ar[k]
        );
        expect(copied).toEqual([]);
    });

    it('writes Arabic values in Arabic script', () => {
        // Latin technical tokens (SSL, URL, X-Workspace-Id, Sentinel) are kept
        // deliberately, so require Arabic script to be present rather than
        // requiring Latin to be absent.
        const notArabic = Object.entries(ar)
            .filter(([k]) => k !== 'alerts.email.subject')
            .filter(([, v]) => !/[؀-ۿ]/.test(v))
            .map(([k]) => k);
        expect(notArabic).toEqual([]);
    });
});
