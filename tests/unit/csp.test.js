'use strict';

// ============================================================================
// CSP policy guard
// ----------------------------------------------------------------------------
// The API's Content-Security-Policy stays hash-free and exception-free: no
// unsafe-inline, no unsafe-eval, no hash sources. When the SPA needed a
// pre-paint theme boot, the answer was a same-origin file
// (frontend/public/theme-boot.js), not a carve-out — this test keeps it that
// way, and keeps index.html free of inline scripts so the file-based answer
// cannot silently regress into a hash coupling again (which also broke the
// moment Vite minified the HTML).
// ============================================================================

const { readFileSync } = require('fs');
const { join } = require('path');

const ROOT = join(__dirname, '..', '..');

describe('CSP policy', () => {
    it('keeps scriptSrc free of exceptions', () => {
        const src = readFileSync(join(ROOT, 'src', 'middleware', 'security.js'), 'utf8');
        expect(src).toMatch(/scriptSrc:\s*\["'self'"\]/);
        expect(src).not.toMatch(/unsafe-inline|unsafe-eval|'sha256-/);
    });

    it('ships no inline scripts in the SPA shell', () => {
        const html = readFileSync(join(ROOT, 'frontend', 'index.html'), 'utf8');
        const scripts = html.match(/<script\b[^>]*>/g) || [];
        expect(scripts.length).toBeGreaterThan(0);
        for (const tag of scripts) {
            expect(tag).toMatch(/src=/);
        }
    });

    it('ships the theme boot as a same-origin file that only flips light', () => {
        const boot = readFileSync(join(ROOT, 'frontend', 'public', 'theme-boot.js'), 'utf8');
        expect(boot).toContain("localStorage.getItem('sentinel:theme')");
        expect(boot).toContain("dataset.theme = 'light'");
        expect(boot).not.toMatch(/fetch|XMLHttpRequest|eval|new Function/);
    });
});
