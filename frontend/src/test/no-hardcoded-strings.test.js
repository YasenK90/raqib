import { describe, it, expect } from 'vitest';
import { readFileSync, globSync } from 'fs';
import { resolve, dirname, relative } from 'path';
import { fileURLToPath } from 'url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

// The landing page is deliberately English-only: Arabic is a convenience
// locale and marketing copy is out of scope (spec 2026-08-09).
const appFiles = () =>
  [
    ...globSync(resolve(root, 'pages/*.jsx')),
    ...globSync(resolve(root, 'pages/admin/*.jsx')),
    resolve(root, 'components/Layout.jsx'),
  ].filter((f) => !f.includes('/landing/'));

describe('no hardcoded user-visible strings', () => {
  it('finds no multi-word capitalised JSX text in pages or Layout', () => {
    // Heuristic on purpose: multi-word Capitalised text between tags is
    // almost always prose, while single words ("Save") collide with JSX
    // identifiers and would drown the signal in false positives. Those are
    // caught by the per-file pass, not here — a green run means no
    // regression, not proven completeness.
    const offenders = [];
    for (const file of appFiles()) {
      const src = readFileSync(file, 'utf8');
      const matches = src.match(/>\s*[A-Z][a-z]+ [A-Za-z ]{2,40}\s*</g) || [];
      if (matches.length) {
        offenders.push(`${relative(root, file)}: ${matches.slice(0, 3).join(' | ')}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it('finds no hardcoded placeholder or aria-label prose', () => {
    // Placeholders and aria-labels are invisible to the JSX-text check above
    // but are read aloud by screen readers and shown in every empty input.
    const offenders = [];
    for (const file of appFiles()) {
      const src = readFileSync(file, 'utf8');
      const matches =
        src.match(/(?:placeholder|aria-label)="[A-Za-z][^"]{3,}"/g) || [];
      // Literal input examples (an email or URL sample) stay untranslated by
      // design — they are data, not prose.
      const prose = matches.filter(
        (m) => !/@|https?:|^\W*placeholder="[+\d]/.test(m)
      );
      if (prose.length) {
        offenders.push(`${relative(root, file)}: ${prose.slice(0, 3).join(' | ')}`);
      }
    }
    expect(offenders).toEqual([]);
  });
});
