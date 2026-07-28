import { createClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || 'http://localhost:54321';
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY || 'public-anon-key';

export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
    auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        storageKey: 'sentinel-auth',
        // Disable navigator.locks-based locking. supabase-js v2 wraps
        // getSession()/setSession() in a Web Lock; if a lock is ever held
        // (multi-tab, StrictMode double-mount, or a stuck lock) the call hangs
        // forever — which shows up as "stuck signing in" and a blank page on
        // reload (loading never clears). This no-op lock runs the callback
        // immediately without acquiring anything.
        lock: async (_name, _acquireTimeout, fn) => fn(),
    },
});
