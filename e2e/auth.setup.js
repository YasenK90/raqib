'use strict';

// Setup project: log in through the real form once and save the session.
// Skips entirely when no credentials are configured — the authed project's
// specs then skip on the same guard (see requiresAuth in helpers).

const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');

const AUTHED = Boolean(process.env.E2E_EMAIL && process.env.E2E_PASSWORD);
const STORAGE_STATE = path.join(__dirname, '.auth', 'user.json');

test('authenticate', async ({ page }) => {
    test.skip(!AUTHED, 'E2E_EMAIL/E2E_PASSWORD not configured — public specs only');

    await page.goto('/login');
    await page.getByLabel(/email/i).fill(process.env.E2E_EMAIL);
    await page.getByLabel(/password/i).fill(process.env.E2E_PASSWORD);
    await page.locator('#login-submit').click();

    // The SPA lands on /dashboard after a successful sign-in.
    await page.waitForURL('**/dashboard', { timeout: 15_000 });
    await expect(page.getByRole('heading', { name: /dashboard/i })).toBeVisible();

    fs.mkdirSync(path.dirname(STORAGE_STATE), { recursive: true });
    await page.context().storageState({ path: STORAGE_STATE });
});
