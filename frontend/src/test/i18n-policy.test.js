import { describe, it, expect } from 'vitest';
import { readFileSync, globSync } from 'fs';
import { resolve, dirname, relative } from 'path';
import { fileURLToPath } from 'url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

// Policy gates for the i18n + RTL work (spec 2026-08-09). These guard the
// invariants that are cheap to break by accident and expensive to notice: a
// hardcoded tracking value silently escapes the Arabic register, and a
// translated landing page contradicts the "convenience locale" scope decision.
describe('i18n policy gates', () => {
  it('has no hardcoded letterspacing left in any component', () => {
    // tracking-[0.15em] bypasses the [dir="rtl"] override, so Arabic would
    // render with severed letter joins in exactly that one spot.
    const files = [
      ...globSync(resolve(root, 'components/**/*.jsx')),
      ...globSync(resolve(root, 'pages/**/*.jsx')),
    ];
    const offenders = files
      .filter((f) => /tracking-\[[0-9.]+em\]/.test(readFileSync(f, 'utf8')))
      .map((f) => relative(root, f));
    expect(offenders).toEqual([]);
  });

  it('leaves the landing page English-only', () => {
    // Arabic is a convenience locale, not co-primary; marketing copy is out of
    // scope. The landing page does use the tracking variables, which is fine —
    // in LTR they resolve to the same Latin values as before.
    const localised = globSync(resolve(root, 'pages/landing/**/*.jsx'))
      .filter((f) => readFileSync(f, 'utf8').includes('useLocale'))
      .map((f) => relative(root, f));
    expect(localised).toEqual([]);
  });

  it('routes every tracking utility through one of the four register variables', () => {
    // The register only works if tracking values are variables the
    // [dir="rtl"] block can override. Any other tracking- utility (a literal,
    // or a one-off variable) escapes it.
    const allowed = /^tracking-\((--tracking-(kicker|header|badge|button))\)$/;
    const files = [
      ...globSync(resolve(root, 'components/**/*.jsx')),
      ...globSync(resolve(root, 'pages/**/*.jsx')),
    ];
    const offenders = [];
    for (const f of files) {
      for (const cls of readFileSync(f, 'utf8').match(/tracking-[^\s"'`]+/g) || []) {
        // tracking-normal / -tight / -widest are Tailwind's own named scale and
        // are direction-neutral, so they need no override.
        if (/^tracking-(normal|tight|tighter|wide|wider|widest)$/.test(cls)) continue;
        if (!allowed.test(cls)) offenders.push(`${relative(root, f)}: ${cls}`);
      }
    }
    expect(offenders).toEqual([]);
  });
});
