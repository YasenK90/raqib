import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { resolve, dirname, relative } from 'path';
import { fileURLToPath } from 'url';
import { filesIn } from './helpers/files';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

// The landing page is deliberately English-only: Arabic is a convenience
// locale and marketing copy is out of scope (spec 2026-08-09).
const appFiles = () =>
  [
    ...filesIn(resolve(root, 'pages')),
    ...filesIn(resolve(root, 'pages/admin')),
    resolve(root, 'components/Layout.jsx'),
  ].filter((f) => !f.includes('/landing/'));

describe('no hardcoded user-visible strings', () => {
  it('sweeps the pages it claims to sweep', () => {
    // Both gates below pass trivially on an empty file list, so pin the sweep
    // itself: 14 app pages + 4 admin + Layout, minus nothing (landing is
    // excluded by path, and lives in its own subdirectory).
    const files = appFiles();
    expect(files.length).toBeGreaterThan(15);
    expect(files.some((f) => f.endsWith('Layout.jsx'))).toBe(true);
    expect(files.some((f) => f.includes('/admin/'))).toBe(true);
    expect(files.every((f) => !f.includes('/landing/'))).toBe(true);
  });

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
