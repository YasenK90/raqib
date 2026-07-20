import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { supabase } from '../lib/supabase';

/**
 * OAuth callback handler.
 *
 * Supabase redirects here after Google (or any OAuth) sign-in.
 * Depending on the auth flow type:
 *   - Implicit flow: tokens arrive in URL hash (#access_token=...&refresh_token=...)
 *   - PKCE flow: an authorization code arrives as a query param (?code=...)
 *
 * We handle both, wait for the session to be established, then redirect to /dashboard.
 */
export const AuthCallback = () => {
    const navigate = useNavigate();
    const [searchParams] = useSearchParams();
    const [error, setError] = useState(null);

    useEffect(() => {
        let timeout;
        let subscription;

        const handleCallback = async () => {
            try {
                // PKCE flow: exchange the ?code= param for a session
                const code = searchParams.get('code');
                if (code) {
                    const { error: exchangeError } = await supabase.auth.exchangeCodeForSession(code);
                    if (exchangeError) throw exchangeError;
                    navigate('/dashboard', { replace: true });
                    return;
                }

                // Implicit flow: Supabase parses hash fragments automatically.
                // Check if a session is already available.
                const { data: { session }, error: sessionError } = await supabase.auth.getSession();

                if (sessionError) throw sessionError;

                if (session) {
                    navigate('/dashboard', { replace: true });
                    return;
                }

                // Session not ready yet — wait for onAuthStateChange
                const { data: { subscription: sub } } = supabase.auth.onAuthStateChange((event, session) => {
                    if (event === 'SIGNED_IN' && session) {
                        sub.unsubscribe();
                        if (timeout) clearTimeout(timeout);
                        navigate('/dashboard', { replace: true });
                    }
                });
                subscription = sub;

                // Timeout fallback — if nothing happens in 10s, redirect to login
                timeout = setTimeout(() => {
                    sub.unsubscribe();
                    setError('Authentication timed out. Please try signing in again.');
                    setTimeout(() => navigate('/login', { replace: true }), 2000);
                }, 10000);
            } catch (err) {
                console.error('OAuth callback error:', err);
                setError(err.message || 'Authentication failed. Please try again.');
                setTimeout(() => navigate('/login', { replace: true }), 2000);
            }
        };

        handleCallback();

        return () => {
            if (timeout) clearTimeout(timeout);
            if (subscription) subscription.unsubscribe();
        };
    }, [navigate, searchParams]);

    // Handle error params from failed OAuth (Supabase sends error details as hash fragments)
    useEffect(() => {
        const hash = window.location.hash;
        if (hash) {
            const params = new URLSearchParams(hash.substring(1));
            const errorDesc = params.get('error_description');
            if (errorDesc) {
                setError(decodeURIComponent(errorDesc));
                setTimeout(() => navigate('/login', { replace: true }), 3000);
            }
        }
    }, [navigate]);

    if (error) {
        return (
            <div className="flex min-h-screen items-center justify-center">
                <div className="text-center">
                    <div className="text-danger text-sm mb-2">{error}</div>
                    <p className="text-text-tertiary text-xs">Redirecting to login...</p>
                </div>
            </div>
        );
    }

    return (
        <div className="flex min-h-screen items-center justify-center">
            <div className="text-center">
                <div className="w-8 h-8 border-2 border-brand-500 border-t-transparent rounded-full animate-spin mx-auto mb-4" />
                <p className="text-text-secondary text-sm">Completing sign in...</p>
            </div>
        </div>
    );
};
