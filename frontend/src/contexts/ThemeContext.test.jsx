import { describe, it, expect, afterEach, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ThemeProvider, useTheme } from './ThemeContext';

// Theme is a device preference with a pre-paint boot script in index.html.
// What the provider owns: persistence to localStorage under 'sentinel:theme',
// the data-theme attribute (light only — dark is the :root default), and the
// color-scheme/theme-color metas the boot script also touches.

function Probe() {
    const { theme, setTheme } = useTheme();
    return (
        <div>
            <span data-testid="current">{theme}</span>
            <button onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}>toggle</button>
        </div>
    );
}

// jsdom's blank document has no metas; index.html ships them and the provider
// updates them. Recreate the ones the assertions read.
beforeEach(() => {
    for (const name of ['color-scheme', 'theme-color']) {
        if (!document.querySelector(`meta[name="${name}"]`)) {
            const meta = document.createElement('meta');
            meta.setAttribute('name', name);
            document.head.appendChild(meta);
        }
    }
});

afterEach(() => {
    // Tolerates the throwing stub installed by the unavailable-storage test.
    try { window.localStorage.clear(); } catch { /* stubbed */ }
    delete document.documentElement.dataset.theme;
});

describe('ThemeContext', () => {
    it('defaults to dark without a stored preference', () => {
        render(<ThemeProvider><Probe /></ThemeProvider>);
        expect(screen.getByTestId('current').textContent).toBe('dark');
        expect(document.documentElement.dataset.theme).toBeUndefined();
    });

    it('writes data-theme, metas and localStorage on switch to light', async () => {
        const user = userEvent.setup();
        render(<ThemeProvider><Probe /></ThemeProvider>);

        await user.click(screen.getByText('toggle'));

        expect(screen.getByTestId('current').textContent).toBe('light');
        expect(document.documentElement.dataset.theme).toBe('light');
        expect(document.querySelector('meta[name="color-scheme"]')?.content).toBe('light');
        expect(document.querySelector('meta[name="theme-color"]')?.content).toBe('#F7F4EE');
        expect(window.localStorage.getItem('sentinel:theme')).toBe('light');
    });

    it('starts light when storage already says light — the boot-script contract', () => {
        window.localStorage.setItem('sentinel:theme', 'light');
        render(<ThemeProvider><Probe /></ThemeProvider>);
        expect(screen.getByTestId('current').textContent).toBe('light');
        expect(document.documentElement.dataset.theme).toBe('light');
    });

    it('reverts the attribute when switching back to dark', async () => {
        const user = userEvent.setup();
        render(<ThemeProvider><Probe /></ThemeProvider>);

        await user.click(screen.getByText('toggle'));
        expect(document.documentElement.dataset.theme).toBe('light');
        await user.click(screen.getByText('toggle'));

        expect(screen.getByTestId('current').textContent).toBe('dark');
        expect(document.documentElement.dataset.theme).toBeUndefined();
        expect(document.querySelector('meta[name="color-scheme"]')?.content).toBe('dark');
        expect(window.localStorage.getItem('sentinel:theme')).toBe('dark');
    });

    it('survives unavailable localStorage', () => {
        const real = window.localStorage;
        Object.defineProperty(window, 'localStorage', {
            configurable: true,
            get() { throw new Error('storage blocked'); },
        });
        try {
            render(<ThemeProvider><Probe /></ThemeProvider>);
            // Defaults to dark and must not throw.
            expect(screen.getByTestId('current').textContent).toBe('dark');
        } finally {
            // Restore as a plain value property: jsdom owns localStorage as an
            // own accessor here, so a delete would leave it undefined and the
            // stub would leak into every later suite in this worker.
            Object.defineProperty(window, 'localStorage', { configurable: true, value: real });
        }
    });
});
