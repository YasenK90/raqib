'use strict';

const { createClient } = require('@supabase/supabase-js');

// ── Service-role client (bypasses RLS — for worker/webhook operations) ──
const supabaseAdmin = createClient(
    /** @type {string} */ (process.env.SUPABASE_URL),
    /** @type {string} */ (process.env.SUPABASE_SERVICE_ROLE_KEY),
    {
        auth: { persistSession: false, autoRefreshToken: false }
    }
);

// ── Dedicated auth client for password sign-in / token refresh ──────────────
// signInWithPassword()/refreshSession() store the returned user session ON the
// client instance and thereafter attach that user's JWT as the Authorization
// header to every PostgREST request — silently downgrading the client from
// service_role to that user's RLS scope. Running those calls on `supabaseAdmin`
// therefore poisons the shared singleton for all later admin/service queries
// (e.g. /api/admin/stats would see only the last-logged-in user's workspace).
// Keep them on this isolated client so the service-role singleton stays clean.
const supabaseAuth = createClient(
    /** @type {string} */ (process.env.SUPABASE_URL),
    /** @type {string} */ (process.env.SUPABASE_ANON_KEY),
    {
        auth: { persistSession: false, autoRefreshToken: false }
    }
);

/**
 * Create a tenant-scoped Supabase client using the user's JWT.
 * All queries through this client respect RLS policies.
 * @param {string} accessToken Supabase JWT from the authenticated session
 * @returns {ReturnType<typeof createClient>} tenant-scoped client
 */
function createUserClient(accessToken) {
    return createClient(
        /** @type {string} */ (process.env.SUPABASE_URL),
        /** @type {string} */ (process.env.SUPABASE_ANON_KEY),
        {
            global: {
                headers: { Authorization: `Bearer ${accessToken}` }
            },
            auth: { persistSession: false, autoRefreshToken: false }
        }
    );
}

module.exports = { supabaseAdmin, supabaseAuth, createUserClient };
