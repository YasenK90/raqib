import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => readFileSync(resolve(root, f), 'utf8');

// Every file that renders a domain URL, an email address, or an invoice
// identifier. These are machine-readable strings: inside an RTL container the
// bidi algorithm reorders their neutral characters, so "example.com/path."
// renders with the dot and slash at the wrong end. Locking the element to LTR
// is the fix — text-start keeps its alignment following the reading direction.
const FILES_WITH_LTR_DATA = [
  'pages/Domains.jsx',
  'pages/DomainDetail.jsx',
  'pages/Dashboard.jsx',
  'pages/Incidents.jsx',
  'pages/Team.jsx',
  'pages/Settings.jsx',
  'pages/ForgotPassword.jsx',
  'pages/admin/AdminDomains.jsx',
  'pages/admin/AdminWorkspaces.jsx',
];

describe('mixed-direction content', () => {
  it.each(FILES_WITH_LTR_DATA)('locks machine-readable data to LTR in %s', (file) => {
    expect(read(file)).toContain('dir="ltr"');
  });

  it('flips directional icons under RTL', () => {
    // Chevrons and arrows encode "forward"/"back", which mirrors in RTL.
    // Symbolic icons (globe, shield, gear) and magnitude icons (TrendingUp)
    // must not flip — up is up in every writing direction.
    const css = read('index.css');
    expect(css).toContain('icon-directional');
    const rtlBlock = css.slice(css.indexOf('[dir="rtl"]'));
    expect(rtlBlock).toContain('scaleX(-1)');
  });
});
