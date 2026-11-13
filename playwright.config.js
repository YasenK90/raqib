'use strict';

// ============================================================================
// Playwright E2E — against a REAL deployed stack, not a local one
// ----------------------------------------------------------------------------
// The unit/integration suites mock Supabase; this suite is the only thing
// that exercises auth → session → workspace → page render against real
// services. That is why it needs a base URL: point E2E_BASE_URL at any
// running stack (staging, the VPS, a local docker compose) and run
// `npm run test:e2e`.
//
// Without E2E_BASE_URL every test self-skips — CI runs the job only when the
// repo variable exists, and a local `npm test` never trips over it.
//
// Browser: Playwright's bundled Chromium normally; set E2E_BROWSER_PATH to a
// system Chromium-based binary when bundled browsers are unavailable (the
// dev box uses Brave: E2E_BROWSER_PATH=/opt/brave-bin/brave).
//
// Auth: when E2E_EMAIL + E2E_PASSWORD are set, a setup project logs in once
// through the real form and saves the session to e2e/.auth/user.json; the
// authenticated specs then run with that storageState. Without them, the
// authenticated specs skip and only the public ones run.
// ============================================================================

const { defineConfig, devices } = require('@playwright/test');

const BASE_URL = process.env.E2E_BASE_URL || '';
const AUTHED = Boolean(process.env.E2E_EMAIL && process.env.E2E_PASSWORD);
const STORAGE_STATE = 'e2e/.auth/user.json';

module.exports = defineConfig({
    testDir: './e2e',
    timeout: 30_000,
    expect: { timeout: 10_000 },
    fullyParallel: false,
    workers: 1,
    retries: process.env.CI ? 1 : 0,
    reporter: process.env.CI ? [['list'], ['github']] : [['list']],

    use: {
        baseURL: BASE_URL || 'http://localhost',
        headless: true,
        trace: 'retain-on-failure',
        executablePath: process.env.E2E_BROWSER_PATH || undefined,
    },

    projects: [
        // 1. Log in once through the real form (skipped without credentials).
        {
            name: 'setup',
            testMatch: /auth\.setup\.js/,
        },
        // 2. Public specs — no session needed.
        {
            name: 'public',
            testMatch: /public\.spec\.js/,
            use: { ...devices['Desktop Chrome'] },
        },
        // 3. Authenticated specs — reuse the saved session.
        {
            name: 'authed',
            testMatch: /core\.spec\.js/,
            dependencies: ['setup'],
            use: {
                ...devices['Desktop Chrome'],
                storageState: AUTHED ? STORAGE_STATE : undefined,
            },
        },
    ],
});
