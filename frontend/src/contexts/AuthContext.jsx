import React, { createContext, useContext, useEffect, useState, useCallback, useMemo } from 'react';
import { api, setActiveWorkspaceId } from '../lib/api';
import { supabase } from '../lib/supabase';
import { queryClient } from '../lib/queryClient';

const AuthContext = createContext({});

const WS_STORAGE_KEY = 'sentinel_active_workspace';

// Guard against any supabase-js call hanging forever (e.g. a stuck Web Lock).
// Resolves to `fallback` if the promise doesn't settle within `ms`.
const withTimeout = (promise, ms, fallback) =>
    Promise.race([
        Promise.resolve(promise).catch(() => fallback),
        new Promise((resolve) => setTimeout(() => resolve(fallback), ms)),
    ]);


/**
 * Full-screen boot state shown while the session is restored. Language-neutral
 * on purpose: LocaleProvider sits *inside* AuthProvider, so t() is unavailable
 * here.
 */
function BootFallback() {
    return (
        <div className="flex min-h-screen items-center justify-center bg-card" role="status" aria-busy="true">
            <div className="h-10 w-10 animate-spin rounded-full border-2 border-muted border-t-primary" />
        </div>
    );
}

export const AuthProvider = ({ children }) => {
    const [user, setUser] = useState(null);
    const [workspace, setWorkspace] = useState(null);
    const [profile, setProfile] = useState(null);
    const [membership, setMembership] = useState(null);
    const [workspaces, setWorkspaces] = useState([]);
    const [isAdmin, setIsAdmin] = useState(false);
    const [loading, setLoading] = useState(true);

    // Helpers the memoised context value depends on — all wrapped in
    // useCallback so the value holds between renders.
    const applyProfile = useCallback((data) => {
        setUser(data.user);
        const ws = data.workspace || null;
        setWorkspace(ws);
        setProfile(data.profile || null);
        setMembership(data.membership || null);
        setIsAdmin(data.is_admin || false);

        // Set active workspace ID for API headers
        if (ws?.id) {
            setActiveWorkspaceId(ws.id);
            try { localStorage.setItem(WS_STORAGE_KEY, ws.id); } catch { /* storage unavailable */ }
        }
    }, []);

    const clearProfile = useCallback(() => {
        setUser(null);
        setWorkspace(null);
        setProfile(null);
        setMembership(null);
        setWorkspaces([]);
        setIsAdmin(false);
        setActiveWorkspaceId(null);
        try { localStorage.removeItem(WS_STORAGE_KEY); } catch { /* storage unavailable */ }
    }, []);

    // Fetch all workspaces the user belongs to
    const fetchWorkspaces = useCallback(async () => {
        try {
            const res = await api.auth.workspaces();
            setWorkspaces(res.workspaces || []);
            return res.workspaces || [];
        } catch {
            return [];
        }
    }, []);

    // Switch to a different workspace
    const switchWorkspace = useCallback(async (workspaceId) => {
        // Find workspace in the list
        let ws = workspaces.find(w => w.id === workspaceId);

        // If not in list yet, refetch
        if (!ws) {
            const fresh = await fetchWorkspaces();
            ws = fresh.find(w => w.id === workspaceId);
        }

        if (!ws) return;

        // Update state
        setWorkspace({
            id: ws.id,
            name: ws.name,
            plan_tier: ws.plan_tier,
            subscription_status: ws.subscription_status,
            logo_url: ws.logo_url,
        });
        setMembership({ role: ws.role, workspace_id: ws.id });
        setActiveWorkspaceId(ws.id);
        try { localStorage.setItem(WS_STORAGE_KEY, ws.id); } catch { /* storage unavailable */ }
        // Drop every cached query: the old workspace's data must not survive
        // the switch, and mounted pages re-key under the new workspace id
        // (the qk helpers carry it) and refetch from scratch.
        queryClient.clear();
    }, [workspaces, fetchWorkspaces]);

    // Initialize auth state
    useEffect(() => {
        let mounted = true;

        async function initializeAuth() {
            try {
                const { data: { session } } = await withTimeout(
                    supabase.auth.getSession(),
                    3000,
                    { data: { session: null } }
                );

                if (session) {
                    // Profile and workspace list are independent — fetch them
                    // concurrently instead of two sequential round trips on
                    // every hard reload.
                    const [data, wsList] = await Promise.all([
                        api.auth.me(),
                        api.auth.workspaces().then(r => r.workspaces || []).catch(() => []),
                    ]);
                    if (mounted) {
                        applyProfile(data);

                        if (mounted) {
                            setWorkspaces(wsList);

                            // Restore previously selected workspace if different from default
                            const savedId = localStorage.getItem(WS_STORAGE_KEY);
                            const currentId = data.workspace?.id;
                            if (savedId && savedId !== currentId && wsList.some(w => w.id === savedId)) {
                                const saved = wsList.find(w => w.id === savedId);
                                setWorkspace({
                                    id: saved.id,
                                    name: saved.name,
                                    plan_tier: saved.plan_tier,
                                    subscription_status: saved.subscription_status,
                                    logo_url: saved.logo_url,
                                });
                                setMembership({ role: saved.role, workspace_id: saved.id });
                                setActiveWorkspaceId(saved.id);
                            }
                        }
                    }
                }
            } catch (err) {
                console.error('Auth initialization failed', err);
            } finally {
                if (mounted) {
                    setLoading(false);
                }
            }
        }

        initializeAuth();

        // Listen for auth changes.
        // NOTE: the callback must NOT await other supabase-js auth calls directly.
        // supabase-js serializes auth operations behind a per-client lock and
        // awaits every onAuthStateChange listener *inside* the setSession/getSession
        // that emitted the event. Our handler calls api.auth.me(), which calls
        // supabase.auth.getSession() — re-entering the same client and deadlocking
        // the original setSession() forever (login button stuck on "Signing in…",
        // no navigation). Deferring the work with setTimeout(…, 0) runs it after
        // the emitting call has released the lock. See supabase-js #762.
        const { data: { subscription } } = supabase.auth.onAuthStateChange((event) => {
            if (!mounted) return;

            if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED') {
                setTimeout(async () => {
                    if (!mounted) return;
                    try {
                        const [data, wsList] = await Promise.all([
                            api.auth.me(),
                            api.auth.workspaces().then(r => r.workspaces || []).catch(() => []),
                        ]);
                        if (mounted) {
                            applyProfile(data);
                            setWorkspaces(wsList);
                        }
                    } catch (err) {
                        console.error('Failed to sync user data after auth event', err);
                    }
                }, 0);
            } else if (event === 'SIGNED_OUT') {
                clearProfile();
            }
        });

        return () => {
            mounted = false;
            subscription.unsubscribe();
        };
    }, []);

    const login = useCallback(async (email, password) => {
        const data = await api.auth.login({ email, password });
        applyProfile(data);
        if (data.access_token && data.refresh_token) {
            await supabase.auth.setSession({
                access_token: data.access_token,
                refresh_token: data.refresh_token
            });
        }
        // Fetch workspaces after login
        fetchWorkspaces();
        return data;
    }, [fetchWorkspaces]);

    const loginWithGoogle = useCallback(async () => {
        const { error } = await supabase.auth.signInWithOAuth({
            provider: 'google',
            options: {
                redirectTo: window.location.origin + '/auth/callback',
            }
        });
        if (error) throw error;
    }, []);

    const signup = useCallback(async (email, password, workspace_name) => {
        const data = await api.auth.signup({ email, password, workspace_name });
        // Email verification is enforced: the account is unconfirmed and no
        // session is issued. The user verifies via the Supabase email, then
        // signs in — applyProfile happens on that login instead.
        return data;
    }, []);

    const logout = useCallback(async () => {
        try {
            await supabase.auth.signOut();
        } finally {
            clearProfile();
        }
    }, [clearProfile]);

    const refreshProfile = useCallback(async () => {
        try {
            const data = await api.auth.me();
            applyProfile(data);
            fetchWorkspaces();
        } catch (err) {
            console.error('Failed to refresh profile', err);
        }
    }, [applyProfile, fetchWorkspaces]);

    // Memoised: every consumer (Layout, the notification bell, all pages)
    // re-renders on any auth state tick otherwise.
    const value = useMemo(() => ({
        user,
        workspace,
        profile,
        membership,
        workspaces,
        isAdmin,
        loading,
        login,
        loginWithGoogle,
        signup,
        logout,
        refreshProfile,
        switchWorkspace,
        fetchWorkspaces,
    }), [user, workspace, profile, membership, workspaces, isAdmin, loading,
        login, loginWithGoogle, signup, logout, refreshProfile, switchWorkspace, fetchWorkspaces]);

    return (
        <AuthContext.Provider value={value}>
            {/* Boot screen: session restore runs getSession + /auth/me + workspaces,
                so a hard reload into /dashboard otherwise renders pure blank. */}
            {loading ? <BootFallback /> : children}
        </AuthContext.Provider>
    );
};

export const useAuth = () => {
    return useContext(AuthContext);
};
