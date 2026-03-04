'use strict';

const { createClient } = require('@supabase/supabase-js');

// ── Service-role client (bypasses RLS — for worker/webhook operations) ──
const supabaseAdmin = createClient(
    process.env.SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY,
    {
        auth: { persistSession: false, autoRefreshToken: false }
    }
);

/**
 * Create a tenant-scoped Supabase client using the user's JWT.
 * All queries through this client respect RLS policies.
 * @param {string} accessToken — Supabase JWT from the authenticated session
 * @returns {import('@supabase/supabase-js').SupabaseClient}
 */
function createUserClient(accessToken) {
    return createClient(
        process.env.SUPABASE_URL,
        process.env.SUPABASE_ANON_KEY,
        {
            global: {
                headers: { Authorization: `Bearer ${accessToken}` }
            },
            auth: { persistSession: false, autoRefreshToken: false }
        }
    );
}

module.exports = { supabaseAdmin, createUserClient };
