import React, { useEffect, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { useLocale } from '../../contexts/LocaleContext';

// SUBSCRIPTION NOTICE — the landing pages for the links inside status-page
// emails: the confirmation link (double opt-in completion) and the one-click
// unsubscribe footer. Public, no session. The endpoints answer 200/404 with
// no subscriber enumeration, and this page mirrors that honesty: success and
// failure get two states, nothing more.

async function callPublicApi(path) {
    const res = await fetch(path);
    if (!res.ok) throw new Error('failed');
    return res.json();
}

export function SubscriptionNotice({ mode }) {
    const { slug } = useParams();
    const [searchParams] = useSearchParams();
    const { t } = useLocale();
    const [state, setState] = useState({ loading: true, ok: false });

    useEffect(() => {
        let cancelled = false;
        const token = searchParams.get('token') || '';
        const sid = searchParams.get('sid') || '';
        const sig = searchParams.get('sig') || '';
        const qs = mode === 'confirm'
            ? `token=${encodeURIComponent(token)}`
            : `sid=${encodeURIComponent(sid)}&sig=${encodeURIComponent(sig)}`;
        callPublicApi(`/api/public/status/${encodeURIComponent(slug)}/${mode}?${qs}`)
            .then(() => { if (!cancelled) setState({ loading: false, ok: true }); })
            .catch(() => { if (!cancelled) setState({ loading: false, ok: false }); });
        return () => { cancelled = true; };
    }, [slug, mode, searchParams]);

    if (state.loading) {
        return (
            <div className="flex min-h-screen items-center justify-center bg-background" role="status" aria-busy="true">
                <div className="h-10 w-10 animate-spin rounded-full border-2 border-muted border-t-primary" />
            </div>
        );
    }

    const titleKey = mode === 'confirm'
        ? (state.ok ? 'status.subscribed.confirmedTitle' : 'status.subscribed.confirmFailedTitle')
        : (state.ok ? 'status.subscribed.unsubscribedTitle' : 'status.subscribed.unsubscribeFailedTitle');
    const bodyKey = mode === 'confirm'
        ? (state.ok ? 'status.subscribed.confirmedBody' : 'status.subscribed.confirmFailedBody')
        : (state.ok ? 'status.subscribed.unsubscribedBody' : 'status.subscribed.unsubscribeFailedBody');

    return (
        <div className="flex min-h-screen items-center justify-center bg-background px-6">
            <div className="max-w-md text-center">
                <p className="font-mono text-[0.6875rem] uppercase tracking-(--tracking-kicker) text-primary">
                    {t('status.kicker')}
                </p>
                <h1 className={`mt-3 font-display text-2xl font-medium ${state.ok ? 'text-foreground' : 'text-foreground'}`}>
                    {t(titleKey)}
                </h1>
                <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
                    {t(bodyKey)}
                </p>
            </div>
        </div>
    );
}
