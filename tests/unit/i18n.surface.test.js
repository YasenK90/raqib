'use strict';

/**
 * Guard: no user-facing prose left hardcoded in the API surface.
 *
 * The i18n conversion was a 130-site sweep, and the failure mode for the next
 * person adding an endpoint is silent — a hardcoded English `message` looks
 * completely normal in review and only shows up as English text in an Arabic UI.
 * This is the check that turns that into a build failure.
 */

const { readdirSync, readFileSync } = require('fs');
const { join, relative } = require('path');

const ROOT = join(__dirname, '..', '..');

function jsFiles(dir) {
    return readdirSync(dir, { withFileTypes: true })
        .filter((e) => e.isFile() && e.name.endsWith('.js'))
        .map((e) => join(dir, e.name));
}

const surface = [
    ...jsFiles(join(ROOT, 'src', 'routes')),
    ...jsFiles(join(ROOT, 'src', 'middleware')),
    join(ROOT, 'server.js'),
];

// The Tap webhook replies to Tap, not to a person: there is no authenticated
// caller and therefore no locale, and the strings are diagnostic codes for a
// machine. Deliberately exempt — see the comment above that handler.
const WEBHOOK_EXEMPT = new Set(['billing.js']);

describe('API surface localisation', () => {
    it('finds the files it means to check', () => {
        // An empty sweep would pass every assertion below while proving nothing.
        expect(surface.length).toBeGreaterThan(10);
        expect(surface.some((f) => f.endsWith('server.js'))).toBe(true);
    });

    it('has no hardcoded `message:` string literals', () => {
        const offenders = [];
        for (const file of surface) {
            const src = readFileSync(file, 'utf8');
            // Single- or double-quoted, or a template literal — all three are
            // ways to ship untranslated prose.
            for (const m of src.match(/message: *['"`][^'"`]{4,}['"`]/g) || []) {
                offenders.push(`${relative(ROOT, file)}: ${m.slice(0, 60)}`);
            }
        }
        expect(offenders).toEqual([]);
    });

    it('keeps `error:` values as machine codes, not prose', () => {
        // `error` is the stable code clients branch on, so it must not be
        // translated — but it also must not be a sentence, or callers end up
        // switching on English prose.
        const offenders = [];
        for (const file of surface) {
            const name = file.split('/').pop();
            if (WEBHOOK_EXEMPT.has(name)) continue;
            const src = readFileSync(file, 'utf8');
            for (const m of src.match(/error: *'[^']+'/g) || []) {
                const value = m.slice(m.indexOf("'") + 1, -1);
                // Codes are TitleCase or a short well-known HTTP reason phrase.
                const isCode = /^[A-Z][A-Za-z]*$/.test(value.replace(/ /g, ''));
                const endsLikeProse = /[.!]$/.test(value);
                if (!isCode || endsLikeProse) {
                    offenders.push(`${relative(ROOT, file)}: ${m}`);
                }
            }
        }
        expect(offenders).toEqual([]);
    });

    it('passes a locale to every t() call on the API surface', () => {
        // t(key) without a locale silently renders English — the exact bug this
        // whole change set exists to remove.
        const offenders = [];
        for (const file of surface) {
            const src = readFileSync(file, 'utf8');
            for (const m of src.match(/t\('(?:errors|messages)\.[a-zA-Z.]+'\s*\)/g) || []) {
                offenders.push(`${relative(ROOT, file)}: ${m}`);
            }
        }
        expect(offenders).toEqual([]);
    });

    it('references only keys that exist in the catalog', () => {
        // A typo'd key renders the key itself to the user. t() logs a warning,
        // but nobody reads worker logs for a 400.
        const en = require('../../src/i18n/catalogs/en');
        const missing = [];
        for (const file of surface) {
            const src = readFileSync(file, 'utf8');
            for (const m of src.match(/t\('((?:errors|messages|alerts)\.[a-zA-Z.]+)'/g) || []) {
                const key = m.slice(3, -1);
                if (!(key in en)) missing.push(`${relative(ROOT, file)}: ${key}`);
            }
        }
        expect(missing).toEqual([]);
    });
});
