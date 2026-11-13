'use strict';

// Shared spec guards. Every spec self-skips without a base URL so a bare
// `npx playwright test` on a machine with no stack running is a clean no-op
// rather than a wall of connection errors.

const { test } = require('@playwright/test');

function guard(test_) {
    test_.beforeEach(async () => {
        test_.skip(!process.env.E2E_BASE_URL, 'E2E_BASE_URL not set');
    });
}

const requiresAuth = Boolean(process.env.E2E_EMAIL && process.env.E2E_PASSWORD);

module.exports = { guard, requiresAuth };
