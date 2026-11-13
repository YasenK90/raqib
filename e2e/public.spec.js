'use strict';

// Public surface smoke — the things a visitor or a client hits with no
// session. Pinned: the landing renders, the login form is present and wired,
// an unknown status slug shows the not-found state, and the security headers
// (CSP) the whole product is built around are actually being served.

const { test, expect } = require('@playwright/test');
const { guard } = require('./helpers');

test.use({ storageState: { cookies: [], origins: [] } }); // public: no session

test.describe('public surface', () => {
    guard(test);

    test('landing renders the hero and sign-in entry point', async ({ page }) => {
        const response = await page.goto('/');

        expect(response.status()).toBe(200);
        await expect(page.locator('h1').first()).toBeVisible();
        // The sign-in route is reachable from the landing chrome.
        await expect(page.locator('a[href="/login"]').first()).toBeVisible();
    });

    test('login form is present and rejects an empty submit', async ({ page }) => {
        await page.goto('/login');

        await expect(page.locator('#login-email')).toBeVisible();
        await expect(page.locator('#login-password')).toBeVisible();
        await expect(page.locator('#login-submit')).toBeVisible();

        await page.locator('#login-submit').click();
        // Still on /login — HTML5 validation or an inline error, no navigation.
        await expect(page).toHaveURL(/\/login/);
    });

    test('unknown status slug shows the not-found state', async ({ page }) => {
        await page.goto('/status/this-slug-does-not-exist-e2e');

        await expect(page.getByText(/page not found/i)).toBeVisible();
    });

    test('serves a content-security-policy header', async ({ page }) => {
        const response = await page.goto('/login');

        // The CSP is file-based and browser-verified in CI (verify:csp); here
        // we only pin that the deployed stack sends it at all.
        expect(response.headers()['content-security-policy']).toBeTruthy();
    });
});
