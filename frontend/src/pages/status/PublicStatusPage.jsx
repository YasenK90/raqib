import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { api } from '../../lib/api';
import { subscribeToStatus } from '../../lib/subscribe';
import { useLocale } from '../../contexts/LocaleContext';
import { formatDate, formatDateTime } from '../../lib/format';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { toast } from 'sonner';

// PUBLIC STATUS PAGE — the agency's client-facing surface at /status/:slug.
// Rendered outside the auth guard, in the dossier register but stripped of
// everything operational: what visitors get is current status, a 30-day
// uptime bar per domain, and incident history. The backend is a strict field
// allowlist; this component renders only what that endpoint returns.

const STATUS_VARIANT = {
    healthy: 'success',
    down: 'down',
    defaced: 'down',
    ssl_warning: 'warning',
    pending: 'pending',
};

const OVERALL = {
    operational: { key: 'status.overall.operational', variant: 'success' },
    degraded: { key: 'status.overall.degraded', variant: 'down' },
};

/** 30-day uptime bar: one cell per day, green→red by uptime. No chart lib. */
function UptimeBars({ days }) {
    return (
        <div className="flex h-6 items-stretch gap-px" dir="ltr" aria-hidden="true">
            {days.map((d) => (
                <div
                    key={d.date}
                    title={`${d.date}: ${d.uptime}%`}
                    className="w-1.5 rounded-[1px]"
                    style={{
                        backgroundColor: d.uptime >= 99.5 ? 'var(--status-healthy)'
                            : d.uptime >= 95 ? 'var(--status-warning)'
                                : d.uptime > 0 ? 'var(--status-down)' : 'var(--status-pending)',
                        opacity: d.uptime === 100 ? 0.55 : 1,
                    }}
                />
            ))}
        </div>
    );
}

const TYPE_KEY = {
    downtime: 'incidents.type.downtime',
    defacement: 'incidents.type.defacement',
    ssl_expiry: 'incidents.type.sslExpiry',
    ssl_warning: 'incidents.type.sslWarning',
    dns_change: 'incidents.type.dnsChange',
    domain_expiry: 'incidents.type.domainExpiry',
    whois_change: 'incidents.type.whoisChange',
  vulnerable_stack: 'incidents.type.vulnerableStack',
};

// `byHost` renders the page resolved by the current hostname instead of a
// slug — the custom-domain surface, where the SPA's root path IS the status
// page. The subscribe form still targets the slug endpoint: the by-host
// payload carries page.slug, so no second subscribe route is needed.
export function PublicStatusPage({ byHost = false } = {}) {
    const { slug } = useParams();
    const { t } = useLocale();
    const [state, setState] = useState({ loading: true, notFound: false, data: null });
    const [subscribed, setSubscribed] = useState(false);

    useEffect(() => {
        let cancelled = false;
        const load = byHost
            ? api.publicStatusByHost(window.location.hostname)
            : api.publicStatus(slug);
        load
            .then((data) => { if (!cancelled) setState({ loading: false, notFound: false, data }); })
            .catch(() => { if (!cancelled) setState({ loading: false, notFound: true, data: null }); });
        return () => { cancelled = true; };
    }, [slug, byHost]);

    // White-labeling: dynamic tab title + favicon from the workspace brand.
    // Before the early returns (hooks order); reads the loaded page's
    // branding, resets on unmount.
    const pageTitle = state.data?.page?.title || state.data?.page?.slug || null;
    const logoUrl = state.data?.page?.branding?.logo_url || null;
    React.useEffect(() => {
        if (!pageTitle) return undefined;
        document.title = pageTitle;
        let link = document.querySelector("link[rel='icon']");
        if (logoUrl) {
            if (!link) {
                link = document.createElement('link');
                link.rel = 'icon';
                document.head.appendChild(link);
            }
            link.href = logoUrl;
        }
        return () => {
            document.title = 'Sentinel — Defacement & Uptime Monitor';
            if (logoUrl && link) link.remove();
        };
    }, [pageTitle, logoUrl]);

    if (state.loading) {
        return (
            <div className="flex min-h-screen items-center justify-center bg-background" role="status" aria-busy="true">
                <div className="h-10 w-10 animate-spin rounded-full border-2 border-muted border-t-primary" />
            </div>
        );
    }

    if (state.notFound || !state.data) {
        return (
            <div className="flex min-h-screen items-center justify-center bg-background px-6">
                <div className="text-center">
                    <h1 className="font-display text-2xl text-foreground">{t('status.notFound.title')}</h1>
                    <p className="mt-2 text-sm text-muted-foreground">{t('status.notFound.body')}</p>
                </div>
            </div>
        );
    }

    const { page, summary, domains, incidents } = state.data;
    const overall = OVERALL[summary.overall] || OVERALL.degraded;
    const branding = page.branding || {};
    const visitorLocale = navigator.language || 'en';

    return (
        <div
            className="min-h-screen bg-background"
            style={branding.brand_color ? { '--color-primary': branding.brand_color } : undefined}
        >
            <div className="mx-auto max-w-3xl px-6 py-14">
                <header className="mb-10">
                    {branding.logo_url && (
                        <img
                            src={branding.logo_url}
                            alt=""
                            className="mb-4 max-h-14 max-w-[240px] object-contain"
                        />
                    )}
                    <p className="font-mono text-[0.6875rem] uppercase tracking-(--tracking-kicker) text-primary">
                        {t('status.kicker')}
                    </p>
                    <h1 className="mt-2 font-display text-4xl font-medium text-foreground">
                        {page.title || page.slug}
                    </h1>
                    <div className="mt-4 inline-flex items-center gap-2 border border-border bg-card px-4 py-2">
                        <span
                            className={`h-2.5 w-2.5 rounded-full ${overall.variant === 'success' ? 'bg-status-healthy' : 'bg-status-down'}`}
                            aria-hidden="true"
                        />
                        <span className="font-mono text-[0.6875rem] uppercase tracking-(--tracking-badge) text-foreground">
                            {t(overall.key)}
                        </span>
                    </div>
                </header>

                <section className="mb-10 space-y-3" aria-label={t('status.domains')}>
                    <h2 className="font-mono text-[0.6875rem] uppercase tracking-(--tracking-header) text-muted-foreground">
                        {t('status.domains')}
                    </h2>
                    {domains.map((d) => (
                        <div key={d.id} className="border border-border bg-card px-5 py-4">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <span dir="ltr" className="font-mono text-[0.85rem] text-foreground">{d.url}</span>
                                <span
                                    className={`font-mono text-[0.6875rem] uppercase tracking-(--tracking-badge) ${
                                        d.status === 'healthy' ? 'text-status-healthy'
                                            : d.status === 'down' || d.status === 'defaced' ? 'text-status-down'
                                                : 'text-status-warning'
                                    }`}
                                >
                                    {t(`domains.status.${d.status === 'healthy' ? 'online' : d.status === 'down' ? 'offline' : d.status === 'defaced' ? 'defaced' : d.status === 'ssl_warning' ? 'sslWarning' : 'pending'}`)}
                                </span>
                            </div>
                            <div className="mt-3 flex items-center justify-between gap-4">
                                <UptimeBars days={d.uptimeByDay} />
                                <span className="whitespace-nowrap font-mono text-[0.8rem] text-muted-foreground" dir="ltr">
                                    {d.uptime30d != null ? `${d.uptime30d}%` : '—'}
                                </span>
                                {d.responseTimeMs != null && (
                                    <span
                                        className="whitespace-nowrap font-mono text-[0.75rem] text-muted-foreground"
                                        dir="ltr"
                                        title={t('status.responseTimeTitle')}
                                    >
                                        {d.responseTimeMs}
                                        {t('status.responseMsUnit')}
                                    </span>
                                )}
                                {typeof d.integrity?.score === 'number' && (
                                    <span
                                        className="whitespace-nowrap font-mono text-[0.75rem] font-semibold"
                                        title={t('status.integrity.title')}
                                        style={{ color: d.integrity.score >= 80 ? 'var(--status-healthy)' : d.integrity.score >= 50 ? 'var(--status-warning)' : 'var(--status-down)' }}
                                    >
                                        {t('status.integrity.title')} {d.integrity.score}
                                    </span>
                                )}
                            </div>
                        </div>
                    ))}
                </section>

                {(state.data.maintenance?.length || 0) > 0 && (
                    <div className="mb-10 space-y-2">
                        {(state.data.maintenance).map((w, i) => (
                            <div key={i} className="border border-status-warning bg-status-warning/10 px-5 py-4">
                                <p className="text-sm font-medium text-foreground">{w.name}</p>
                                <p className="mt-1 text-[0.8rem] text-muted-foreground">
                                    {w.recurrence === 'once' && w.starts_at
                                        ? t('status.maintenance.once', {
                                            when: formatDateTime(w.starts_at, visitorLocale),
                                        })
                                        : t('status.maintenance.recurring')}
                                </p>
                            </div>
                        ))}
                    </div>
                )}

                <section className="space-y-3" aria-label={t('status.incidents')}>
                    <h2 className="font-mono text-[0.6875rem] uppercase tracking-(--tracking-header) text-muted-foreground">
                        {t('status.incidents')}
                    </h2>
                    {incidents.length === 0 ? (
                        <p className="border border-border bg-card px-5 py-4 text-sm text-muted-foreground">
                            {t('status.noIncidents')}
                        </p>
                    ) : (
                        incidents.map((inc, i) => (
                            <div key={`${inc.createdAt}-${i}`} className="border border-border bg-card px-5 py-4">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                    <span className="text-sm font-medium text-foreground">
                                        {t(TYPE_KEY[inc.type] || 'common.type')}
                                        <span dir="ltr" className="ms-2 font-mono text-[0.75rem] text-muted-foreground">
                                            {inc.domainUrl}
                                        </span>
                                    </span>
                                    <span className={`font-mono text-[0.6875rem] uppercase tracking-(--tracking-badge) ${inc.status === 'resolved' ? 'text-status-healthy' : 'text-status-down'}`}>
                                        {inc.status === 'resolved' ? t('incidents.state.resolved') : t('incidents.state.open')}
                                    </span>
                                </div>
                                <p className="mt-1 text-[0.8rem] text-muted-foreground">
                                    {inc.resolvedAt
                                        ? t('status.resolvedOn', { when: formatDateTime(inc.resolvedAt, visitorLocale) })
                                        : t('status.since', { when: formatDateTime(inc.createdAt, visitorLocale) })}
                                </p>
                            </div>
                        ))
                    )}
                </section>

                <section className="mt-10 border border-border bg-card px-5 py-4" aria-label={t('status.subscribe.title')}>
                    {subscribed ? (
                        <p className="text-sm text-status-healthy">{t('status.subscribe.done')}</p>
                    ) : (
                        <SubscribeForm slug={page.slug} onDone={() => setSubscribed(true)} />
                    )}
                </section>

                {!branding.hide_powered_by && (
                    <footer className="mt-14 border-t border-border pt-6 text-center">
                        <p className="font-mono text-[0.6875rem] uppercase tracking-(--tracking-badge) text-muted-foreground">
                            {t('status.poweredBy')}
                            {' '}
                            <span className="text-primary">Sentinel</span>
                            {' · '}
                            {formatDate(new Date(), visitorLocale)}
                        </p>
                    </footer>
                )}
            </div>
        </div>
    );
}

function SubscribeForm({ slug, onDone }) {
    const { t } = useLocale();
    const [email, setEmail] = useState('');
    const [whatsapp, setWhatsapp] = useState('');
    const [busy, setBusy] = useState(false);

    async function handleSubmit(e) {
        e.preventDefault();
        if (!email.trim() || busy) return;
        setBusy(true);
        try {
            await subscribeToStatus(slug, email.trim(), whatsapp.trim());
            onDone();
        } catch {
            toast.error(t('status.subscribe.failed'));
        } finally {
            setBusy(false);
        }
    }

    return (
        <form onSubmit={handleSubmit} className="flex flex-wrap items-end gap-3">
            <div className="min-w-0 flex-1 space-y-1">
                <p className="text-sm text-foreground">{t('status.subscribe.title')}</p>
                <Input
                    type="email"
                    dir="ltr"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@company.com"
                    required
                />
            </div>
            <div className="min-w-0 space-y-1">
                <Label htmlFor="subscribe-whatsapp" className="text-[0.75rem] text-muted-foreground">
                    {t('status.subscribe.whatsappLabel')}
                </Label>
                <Input
                    id="subscribe-whatsapp"
                    type="tel"
                    dir="ltr"
                    className="w-44 font-mono text-[0.8rem]"
                    value={whatsapp}
                    onChange={(e) => setWhatsapp(e.target.value.replace(/[^+\d]/g, ''))}
                    placeholder="+971 50 123 4567"
                />
            </div>
            <Button type="submit" disabled={busy}>
                {busy ? t('common.saving') : t('status.subscribe.cta')}
            </Button>
        </form>
    );
}
