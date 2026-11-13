import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';

// THEME CONTEXT — dark is the product identity; light is the "paper & steel"
// register defined in index.css under :root[data-theme="light"]. Structured on
// LocaleContext: localStorage persistence, lazy read to avoid first-paint
// flash, memoized value, hook that throws outside the provider.
//
// No server-side persistence on purpose: theme is device preference, not
// account state — the same person can want dark on a studio display and light
// on a laptop in the sun. (Deliberately independent of AuthProvider: the
// landing page and login must theme too.)

const STORAGE_KEY = 'sentinel:theme';
const SUPPORTED_THEMES = ['dark', 'light'];
const DEFAULT_THEME = 'dark';

function readCachedTheme() {
    try {
        const stored = window.localStorage.getItem(STORAGE_KEY);
        return SUPPORTED_THEMES.includes(stored) ? stored : DEFAULT_THEME;
    } catch {
        return DEFAULT_THEME;
    }
}

function applyTheme(theme) {
    if (theme === 'light') {
        document.documentElement.dataset.theme = 'light';
    } else {
        // Dark is the :root default — an attribute at all would be noise.
        delete document.documentElement.dataset.theme;
    }
    // Form controls, scrollbars and keyboard UI follow the register.
    const scheme = document.querySelector('meta[name="color-scheme"]');
    if (scheme) scheme.setAttribute('content', theme);
    // Browser chrome (mobile address bar) follows the paper/navy wash.
    const themeColor = document.querySelector('meta[name="theme-color"]');
    if (themeColor) themeColor.setAttribute('content', theme === 'light' ? '#F7F4EE' : '#041C32');
}

export const ThemeContext = createContext(null);

export function ThemeProvider({ children }) {
    const [theme, setTheme] = useState(readCachedTheme);

    useEffect(() => {
        applyTheme(theme);
        try {
            window.localStorage.setItem(STORAGE_KEY, theme);
        } catch {
            /* storage unavailable — session-only theme */
        }
    }, [theme]);

    const value = useMemo(
        () => ({ theme, setTheme, themes: SUPPORTED_THEMES }),
        [theme]
    );

    return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
    const ctx = useContext(ThemeContext);
    if (!ctx) throw new Error('useTheme must be used within ThemeProvider');
    return ctx;
}
