import { describe, it, expect } from 'vitest';
import { readFileSync, globSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

describe('Arabic typographic register', () => {
  it('defines the four tracking variables and zeroes them under [dir=rtl]', () => {
    const css = readFileSync(resolve(root, 'index.css'), 'utf8');
    for (const v of ['kicker', 'header', 'badge', 'button']) {
      expect(css).toContain(`--tracking-${v}:`);
    }
    const rtlBlock = css.slice(css.indexOf('[dir="rtl"]'));
    expect(rtlBlock).toContain('--tracking-kicker: 0');
    expect(rtlBlock).toContain('text-transform: none');
  });

  it('leaves no hardcoded tracking- arbitrary values in ui primitives', () => {
    // Letterspacing severs Arabic letter joining, so every tracking value must
    // flow through a variable the [dir=rtl] block can zero. A hardcoded
    // tracking-[0.15em] silently escapes that override.
    const files = globSync(resolve(root, 'components/ui/*.jsx'));
    const offenders = files
      .filter((f) => /tracking-\[[0-9.]+em\]/.test(readFileSync(f, 'utf8')))
      .map((f) => f.replace(root, ''));
    expect(offenders).toEqual([]);
  });

  it('leaves no hardcoded tracking- arbitrary values in Layout or pages', () => {
    const files = [
      ...globSync(resolve(root, 'components/*.jsx')),
      ...globSync(resolve(root, 'pages/*.jsx')),
      ...globSync(resolve(root, 'pages/admin/*.jsx')),
    ];
    const offenders = files
      .filter((f) => /tracking-\[[0-9.]+em\]/.test(readFileSync(f, 'utf8')))
      .map((f) => f.replace(root, ''));
    expect(offenders).toEqual([]);
  });
});
