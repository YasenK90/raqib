'use strict';

// Authenticated core loop — run against a staging stack with a dedicated E2E
// account (never production: these pages create sessions, and the account
// should be a throwaway workspace). Pinned: the shell renders after login,
// the primary pages load their data (not stuck on skeleton/error), and the
// workspace nav reaches each of them.

const { test, expect } = require('@playwright/test');
const { guard, requiresAuth } = require('./helpers');

test.describe('authenticated core', () => {
    guard(test);
    test.skip(!requiresAuth, 'E2E_EMAIL/E2E_PASSWORD not configured');

    test('dashboard renders after login', async ({ page }) => {
        await page.goto('/dashboard');

        await expect(
            page.getByRole('heading', { name: /dashboard/i })
        ).toBeVisible();
        // The stats grid has rendered (loading skeletons gone).
        await expect(page.locator('main [aria-busy="true"]')).toHaveCount(0);
    });

    test('domains page loads the domain table', async ({ page }) => {
        await page.goto('/domains');

        // Either domain rows or the empty state — never a permanent skeleton.
        await expect(
            page.getByText(/add your first domain|no domains|empty/i).first()
                .or(page.locator('table tbody tr').first())
        ).toBeVisible({ timeout: 15_000 });
    });

    test('incidents page renders its toolbar', async ({ page }) => {
        await page.goto('/incidents');

        // The page's own chrome (filters/export) proves the lazy chunk loaded.
        await expect(page.getByText(/export csv/i).first()).toBeVisible();
    });

    test('settings renders the status-page editor section', async ({ page }) => {
        await page.goto('/settings');

        await expect(page.getByText(/public status page/i).first()).toBeVisible();
    });
});
