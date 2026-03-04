import React, { createContext, useContext, useEffect, useState } from 'react';
import { api } from '../lib/api';
import { supabase } from '../lib/supabase';

const AuthContext = createContext({});

export const AuthProvider = ({ children }) => {
    const [user, setUser] = useState(null);
    const [agency, setAgency] = useState(null);
    const [loading, setLoading] = useState(true);

    // Initialize auth state
    useEffect(() => {
        let mounted = true;

        async function initializeAuth() {
            try {
                const { data: { session } } = await supabase.auth.getSession();

                if (session) {
                    // Sync session with backend to ensure cookie is set and agency exists
                    const data = await api.auth.sync({
                        access_token: session.access_token,
                        refresh_token: session.refresh_token
                    });
                    if (mounted) {
                        setUser(data.user);
                        setAgency(data.agency);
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
                    const data = await api.auth.sync({
                        access_token: session.access_token,
                        refresh_token: session.refresh_token
                    });
                    setUser(data.user);
                    setAgency(data.agency);
                } catch (err) {
                    console.error('Failed to sync user data after auth event', err);
                }
            } else if (event === 'SIGNED_OUT') {
                setUser(null);
                setAgency(null);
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
        return data;
    };

    const logout = async () => {
        try {
            await api.auth.logout();
        } finally {
            await supabase.auth.signOut();
            setUser(null);
            setAgency(null);
        }
    };

    const value = {
        user,
        agency,
        loading,
        login,
        loginWithGoogle,
        signup,
        logout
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
