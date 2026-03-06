import React, { createContext, useContext, useEffect, useState } from 'react';
import { api } from '../lib/api';
import { supabase } from '../lib/supabase';

const AuthContext = createContext({});

export const AuthProvider = ({ children }) => {
    const [user, setUser] = useState(null);
    const [agency, setAgency] = useState(null);
    const [isAdmin, setIsAdmin] = useState(false);
    const [loading, setLoading] = useState(true);

    // Initialize auth state
    useEffect(() => {
        let mounted = true;

        async function initializeAuth() {
            try {
                const { data: { session } } = await supabase.auth.getSession();

                if (session) {
                    // With Supabase purely handling Auth, we just get our profile from the backend
                    // The backend middleware will read the Supabase JWT directly
                    const data = await api.auth.me();
                    if (mounted) {
                        setUser(data.user);
                        setAgency(data.agency);
                        setIsAdmin(data.is_admin || false);
                    }
                }
            } catch (err) {
                console.error('Auth initialization failed', err);
                // Silently fail to unauthenticated state
            } finally {
                if (mounted) {
                    setLoading(false);
                }
            }
        }

        initializeAuth();

        // Listen for auth changes (like token refreshes or other tabs signing out)
        const { data: { subscription } } = supabase.auth.onAuthStateChange(async (event, session) => {
            if (!mounted) return;

            if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED') {
                try {
                    const data = await api.auth.me();
                    setUser(data.user);
                    setAgency(data.agency);
                    setIsAdmin(data.is_admin || false);
                } catch (err) {
                    console.error('Failed to sync user data after auth event', err);
                }
            } else if (event === 'SIGNED_OUT') {
                setUser(null);
                setAgency(null);
                setIsAdmin(false);
            }
        });

        return () => {
            mounted = false;
            subscription.unsubscribe();
        };
    }, []);

    const login = async (email, password) => {
        const data = await api.auth.login({ email, password });
        setUser(data.user);
        setAgency(data.agency);
        setIsAdmin(data.is_admin || false);
        if (data.access_token && data.refresh_token) {
            await supabase.auth.setSession({
                access_token: data.access_token,
                refresh_token: data.refresh_token
            });
        }
        return data;
    };

    const loginWithGoogle = async () => {
        const { error } = await supabase.auth.signInWithOAuth({
            provider: 'google',
            options: {
                redirectTo: window.location.origin + '/dashboard',
            }
        });
        if (error) throw error;
    };

    const signup = async (email, password, agency_name) => {
        const data = await api.auth.signup({ email, password, agency_name });
        setUser(data.user);
        setAgency(data.agency);
        setIsAdmin(data.is_admin || false);
        if (data.access_token && data.refresh_token) {
            await supabase.auth.setSession({
                access_token: data.access_token,
                refresh_token: data.refresh_token
            });
        }
        return data;
    };

    const logout = async () => {
        try {
            await supabase.auth.signOut();
        } finally {
            setUser(null);
            setAgency(null);
            setIsAdmin(false);
        }
    };

    const refreshProfile = async () => {
        try {
            const data = await api.auth.me();
            setUser(data.user);
            setAgency(data.agency);
            setIsAdmin(data.is_admin || false);
        } catch (err) {
            console.error('Failed to refresh profile', err);
        }
    };

    const value = {
        user,
        agency,
        isAdmin,
        loading,
        login,
        loginWithGoogle,
        signup,
        logout,
        refreshProfile
    };

    return (
        <AuthContext.Provider value={value}>
            {!loading && children}
        </AuthContext.Provider>
    );
};

export const useAuth = () => {
    return useContext(AuthContext);
};
