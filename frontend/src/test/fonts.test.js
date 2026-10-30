import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const css = readFileSync(resolve(root, 'index.css'), 'utf8');
const main = readFileSync(resolve(root, 'main.jsx'), 'utf8');
const pkg = JSON.parse(
  readFileSync(resolve(root, '..', 'package.json'), 'utf8')
);

describe('Arabic font stack', () => {
  it('self-hosts the Arabic face rather than hotlinking it', () => {
    expect(pkg.dependencies['@fontsource/ibm-plex-sans-arabic']).toBeDefined();
    // CLAUDE.md §2: @fontsource imports live only in main.jsx.
    for (const weight of [400, 500, 600]) {
      expect(main).toContain(`@fontsource/ibm-plex-sans-arabic/arabic-${weight}.css`);
    }
  });

  it('appends Arabic after the Latin faces in every stack', () => {
    // Order is load-bearing: Latin codepoints must resolve to Inter and
    // JetBrains Mono first. Only glyphs those lack — the Arabic block —
    // fall through to IBM Plex Sans Arabic.
    for (const family of ['--font-sans', '--font-mono', '--font-display']) {
      const line = css
        .split('\n')
        .find((l) => l.trim().startsWith(`${family}:`));
      expect(line, `${family} declaration`).toBeDefined();
      expect(line).toContain('IBM Plex Sans Arabic');
      const arabicAt = line.indexOf('IBM Plex Sans Arabic');
      const latinAt = line.search(/Inter|JetBrains Mono|Cormorant Garamond/);
      expect(latinAt, `${family}: Latin face must precede Arabic`).toBeLessThan(
        arabicAt
      );
    }
  });
});
