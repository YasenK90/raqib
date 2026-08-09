import { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useLocale } from '../contexts/LocaleContext';
import { AuthShell } from '@/components/ui/auth-shell';
import { Kicker } from '@/components/ui/kicker';
import { Skeleton } from '@/components/ui/skeleton';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';

/**
 * OAuth callback handler. Logic preserved verbatim from AuthCallback.jsx.legacy.
 * UI: centered AuthShell with mono AUTHENTICATING kicker + Skeleton states.
 */
export const AuthCallback = () => {
    const { t } = useLocale();
    const navigate = useNavigate();
    const [searchParams] = useSearchParams();
    const [error, setError] = useState(null);

    // The OAuth exchange below must run exactly once. Adding `t` to the
    // effect's deps would re-run it whenever the locale changes, replaying a
    // one-shot code exchange — so the effect reads translations through a ref
    // that always holds the current t().
    const tRef = useRef(t);
    tRef.current = t;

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
                    setError(tRef.current('auth.authTimedOut'));
                    setTimeout(() => navigate('/login', { replace: true }), 2000);
                }, 10000);
            } catch (err) {
                console.error('OAuth callback error:', err);
                setError(err.message || tRef.current('auth.authFailedRetry'));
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

    return (
        <AuthShell variant="centered">
            <div className="space-y-6">
                <div className="space-y-2">
                    <Kicker rule={false}>{t('auth.authenticating')}</Kicker>
                    <h2 className="font-display text-3xl font-medium text-foreground">
                        {error ? t('auth.authFailed') : t('auth.completingSignIn')}
                    </h2>
                </div>
                {error ? (
                    <Alert variant="destructive">
                        <AlertTitle>{t('common.error')}</AlertTitle>
                        <AlertDescription>{error} {t('auth.redirectingToLogin')}</AlertDescription>
                    </Alert>
                ) : (
                    <div className="space-y-3" aria-busy="true">
                        <Skeleton className="h-4 w-3/4" />
                        <Skeleton className="h-4 w-1/2" />
                        <Skeleton className="h-10 w-full" />
                    </div>
                )}
            </div>
        </AuthShell>
    );
};
