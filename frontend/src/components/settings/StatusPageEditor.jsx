import React, { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { api } from '../../lib/api';
import { useLocale } from '../../contexts/LocaleContext';
import { useAuth } from '../../contexts/AuthContext';
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';

// STATUS PAGE EDITOR — slug, title, publish toggle, domain selection. One page
// per workspace (backend enforces UNIQUE workspace_id); the public URL is
// /status/:slug and the page only exists publicly once published.

const SLUG_RE = /^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$/;

export function StatusPageEditor() {
    const { t } = useLocale();
    // Stable references: the [workspace]-style effects elsewhere in the app
    // loop on fresh object literals; here the values are only read once.
    const { workspace, membership } = useAuth();
    const userRole = membership?.role || 'member';
    const canEdit = userRole === 'owner' || userRole === 'admin';

    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [slug, setSlug] = useState('');
    const [title, setTitle] = useState('');
    const [published, setPublished] = useState(false);
    const [domainIds, setDomainIds] = useState([]);
    const [domains, setDomains] = useState([]);
    const [customDomain, setCustomDomain] = useState('');
    const [customDomainToken, setCustomDomainToken] = useState(null);
    const [customDomainVerified, setCustomDomainVerified] = useState(false);
    const [verifying, setVerifying] = useState(false);
    const [subscribers, setSubscribers] = useState([]);
    const [subscriberCounts, setSubscriberCounts] = useState(null);
    const [logoUrl, setLogoUrl] = useState('');
    const [brandColor, setBrandColor] = useState('');
    const [hidePoweredBy, setHidePoweredBy] = useState(false);

    useEffect(() => {
        api.statusPage.get()
            .then((res) => {
                if (res.statusPage) {
                    setSlug(res.statusPage.slug || '');
                    setTitle(res.statusPage.title || '');
                    setPublished(!!res.statusPage.published);
                    setDomainIds(res.statusPage.domain_ids || []);
                    setCustomDomain(res.statusPage.custom_domain || '');
                    setCustomDomainVerified(!!res.statusPage.custom_domain_verified_at);
                    // The token is a public DNS value (it ships in a TXT
                    // record), so the GET returns it too — the instructions
                    // must survive a reload while the domain is unverified.
                    setCustomDomainToken(res.statusPage.custom_domain_token || res.customDomainToken || null);
                } else {
                    // First run: suggest a slug from the workspace name.
                    setSlug((workspace?.name || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60));
                }
                setDomains(res.domains || []);
                setSubscribers(res.subscribers || []);
                setSubscriberCounts(res.subscriberCounts || null);
                setLogoUrl(res.statusPage.logo_url || '');
                setBrandColor(res.statusPage.brand_color || '');
                setHidePoweredBy(!!res.statusPage.hide_powered_by);
            })
            .catch(() => toast.error(t('status.editor.loadFailed')))
            .finally(() => setLoading(false));
    }, []);

    function toggleDomain(id) {
        setDomainIds((ids) => (ids.includes(id) ? ids.filter(x => x !== id) : [...ids, id]));
    }

    async function handleSave(e) {
        e.preventDefault();
        if (!SLUG_RE.test(slug)) {
            toast.error(t('status.editor.invalidSlug'));
            return;
        }
        setSaving(true);
        try {
            const res = await api.statusPage.update({
                slug,
                title,
                published,
                domain_ids: domainIds,
                custom_domain: customDomain.trim() || null,
                logo_url: logoUrl.trim() || null,
                brand_color: brandColor.trim() || null,
                hide_powered_by: hidePoweredBy,
            });
            setSlug(res.statusPage.slug);
            setCustomDomainVerified(!!res.statusPage.custom_domain_verified_at);
            if (res.customDomainToken) setCustomDomainToken(res.customDomainToken);
            toast.success(t('status.editor.saved', { url: `/status/${res.statusPage.slug}` }));
        } catch (err) {
            toast.error(err.message || t('status.editor.saveFailed'));
        } finally {
            setSaving(false);
        }
    }

    if (loading) {
        return (
            <Card>
                <CardHeader><CardTitle>{t('status.editor.title')}</CardTitle></CardHeader>
                <CardContent className="space-y-3">
                    <Skeleton className="h-9 w-full" />
                    <Skeleton className="h-9 w-full" />
                    <Skeleton className="h-9 w-2/3" />
                </CardContent>
            </Card>
        );
    }

    return (
        <Card>
            <form onSubmit={handleSave}>
                <CardHeader>
                    <CardTitle>{t('status.editor.title')}</CardTitle>
                </CardHeader>

                <CardContent className="space-y-6">
                    <p className="max-w-[600px] text-[0.9rem] leading-relaxed text-muted-foreground">
                        {t('status.editor.subtitle')}
                    </p>

                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                        <div className="space-y-2">
                            <Label htmlFor="status-slug">{t('status.editor.slug')}</Label>
                            <Input
                                id="status-slug"
                                dir="ltr"
                                className="font-mono text-[0.8rem]"
                                value={slug}
                                onChange={(e) => setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''))}
                                disabled={!canEdit}
                                required
                            />
                            <p className="text-[0.8rem] text-muted-foreground" dir="ltr">/status/{slug || '…'}</p>
                        </div>
                        <div className="space-y-2">
                            <Label htmlFor="status-title">{t('status.editor.pageTitle')}</Label>
                            <Input
                                id="status-title"
                                value={title}
                                onChange={(e) => setTitle(e.target.value)}
                                disabled={!canEdit}
                            />
                        </div>
                    </div>

                    <div className="space-y-2">
                        <Label>{t('status.editor.domains')}</Label>
                        {domains.length === 0 ? (
                            <p className="text-[0.8rem] text-muted-foreground">{t('status.editor.noDomains')}</p>
                        ) : (
                            <div className="max-h-48 space-y-1.5 overflow-y-auto border border-border p-3">
                                {domains.map((d) => (
                                    <label key={d.id} className="flex cursor-pointer items-center gap-3">
                                        <input
                                            type="checkbox"
                                            checked={domainIds.length === 0 || domainIds.includes(d.id)}
                                            onChange={() => toggleDomain(d.id)}
                                            disabled={!canEdit}
                                            className="size-4 accent-[var(--color-primary)]"
                                        />
                                        <span dir="ltr" className="font-mono text-[0.8rem] text-foreground">{d.url}</span>
                                        {!d.isActive && <span className="text-[0.75rem] text-muted-foreground">{t('domains.status.paused')}</span>}
                                    </label>
                                ))}
                            </div>
                        )}
                        <p className="text-[0.8rem] text-muted-foreground">{t('status.editor.domainsHelp')}</p>
                    </div>

                    <div className="space-y-2">
                        <Label htmlFor="status-custom-domain">{t('status.editor.customDomain')}</Label>
                        <div className="flex flex-wrap items-center gap-2">
                            <Input
                                id="status-custom-domain"
                                dir="ltr"
                                className="w-64 font-mono text-[0.8rem]"
                                placeholder="status.clientname.com"
                                value={customDomain}
                                onChange={(e) => setCustomDomain(e.target.value.toLowerCase().replace(/[^a-z0-9.-]/g, ''))}
                                disabled={!canEdit}
                            />
                            {customDomain && (
                                <Button
                                    type="button"
                                    variant="secondary"
                                    size="sm"
                                    disabled={verifying || !canEdit}
                                    onClick={async () => {
                                        setVerifying(true);
                                        try {
                                            const res = await api.statusPage.verifyDomain();
                                            if (res.verified) {
                                                setCustomDomainVerified(true);
                                                toast.success(t('status.editor.verified'));
                                            } else {
                                                toast.error(t('errors.statusPage.notVerified'));
                                            }
                                        } catch (err) {
                                            toast.error(err.message || t('errors.statusPage.verifyFailed'));
                                        } finally {
                                            setVerifying(false);
                                        }
                                    }}
                                >
                                    {verifying ? t('common.saving') : t('status.editor.verify')}
                                </Button>
                            )}
                        </div>
                        <p className="text-[0.8rem] text-muted-foreground">{t('status.editor.customDomainHelp')}</p>
                        {customDomain && !customDomainVerified && customDomainToken && (
                            <div className="border border-status-warning bg-status-warning/10 p-3">
                                <p className="text-[0.8rem] text-foreground">{t('status.editor.dnsInstructions')}</p>
                                <code dir="ltr" className="mt-2 block overflow-x-auto bg-background px-2 py-1 font-mono text-[0.75rem] text-foreground">
                                    _sentinel-verify.{customDomain} TXT "{customDomainToken}"
                                </code>
                            </div>
                        )}
                        {customDomainVerified && (
                            <p className="text-[0.8rem] text-status-healthy">{t('status.editor.domainVerified')}</p>
                        )}
                    </div>

                    <div className="space-y-2">
                        <Label>{t('status.editor.branding')}</Label>
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                            <div className="space-y-1">
                                <Label htmlFor="brand-logo" className="text-[0.75rem] text-muted-foreground">
                                    {t('status.editor.brandLogo')}
                                </Label>
                                <Input
                                    id="brand-logo"
                                    dir="ltr"
                                    className="font-mono text-[0.8rem]"
                                    placeholder="https://yourbrand.com/logo.png"
                                    value={logoUrl}
                                    onChange={(e) => setLogoUrl(e.target.value)}
                                    disabled={!canEdit}
                                />
                            </div>
                            <div className="space-y-1">
                                <Label htmlFor="brand-color" className="text-[0.75rem] text-muted-foreground">
                                    {t('status.editor.brandColor')}
                                </Label>
                                <div className="flex items-center gap-2">
                                    <input
                                        id="brand-color"
                                        type="color"
                                        className="h-8 w-10 cursor-pointer border border-border bg-card"
                                        value={/^#[0-9a-f]{6}$/i.test(brandColor) ? brandColor : '#b98331'}
                                        onChange={(e) => setBrandColor(e.target.value)}
                                        disabled={!canEdit}
                                    />
                                    <Input
                                        dir="ltr"
                                        className="w-28 font-mono text-[0.8rem]"
                                        value={brandColor}
                                        onChange={(e) => setBrandColor(e.target.value)}
                                        disabled={!canEdit}
                                    />
                                </div>
                            </div>
                        </div>
                        <label className="flex cursor-pointer items-center gap-3">
                            <input
                                type="checkbox"
                                checked={hidePoweredBy}
                                onChange={(e) => setHidePoweredBy(e.target.checked)}
                                disabled={!canEdit}
                                className="size-4 accent-[var(--color-primary)]"
                            />
                            <span className="text-sm text-foreground">{t('status.editor.hidePoweredBy')}</span>
                        </label>
                    </div>

                    {subscriberCounts && subscriberCounts.total > 0 && (
                        <div className="space-y-2">
                            <Label>{t('status.editor.subscribers')}</Label>
                            <p className="text-[0.8rem] text-muted-foreground">
                                {t('status.editor.subscribersCounts', {
                                    confirmed: subscriberCounts.confirmed,
                                    pending: subscriberCounts.pending,
                                })}
                            </p>
                            <div className="max-h-48 space-y-1 overflow-y-auto">
                                {subscribers.filter(x => !x.unsubscribed).map((x) => (
                                    <div key={x.id} className="flex items-center justify-between gap-2 border border-border bg-card px-3 py-2">
                                        <div className="min-w-0">
                                            <p className="truncate font-mono text-[0.8rem] text-foreground">{x.email}</p>
                                            <p className="text-[0.7rem] text-muted-foreground">
                                                {x.confirmed
                                                    ? t('status.editor.subscriberConfirmed')
                                                    : t('status.editor.subscriberPending')}
                                                {x.whatsapp ? ` · ${x.whatsapp}` : ''}
                                            </p>
                                        </div>
                                        <div className="flex shrink-0 gap-2">
                                            {!x.confirmed && (
                                                <Button
                                                    type="button"
                                                    variant="secondary"
                                                    size="sm"
                                                    disabled={!canEdit}
                                                    onClick={async () => {
                                                        try {
                                                            await api.statusPage.resendConfirmation(x.id);
                                                            toast.success(t('status.editor.subscriberResent'));
                                                        } catch (err) {
                                                            toast.error(err.message || t('status.editor.subscriberResendFailed'));
                                                        }
                                                    }}
                                                >
                                                    {t('status.editor.subscriberResend')}
                                                </Button>
                                            )}
                                            <Button
                                                type="button"
                                                variant="secondary"
                                                size="sm"
                                                disabled={!canEdit}
                                                onClick={async () => {
                                                    try {
                                                        await api.statusPage.deleteSubscriber(x.id);
                                                        setSubscribers(prev => prev.filter(y => y.id !== x.id));
                                                        setSubscriberCounts(c => c && { ...c, total: c.total - 1, ...(x.confirmed ? { confirmed: c.confirmed - 1 } : { pending: c.pending - 1 }) });
                                                        toast.success(t('status.editor.subscriberRemoved'));
                                                    } catch (err) {
                                                        toast.error(err.message || t('status.editor.subscriberRemoveFailed'));
                                                    }
                                                }}
                                            >
                                                {t('common.delete')}
                                            </Button>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}

                    <label className="flex cursor-pointer items-center gap-3">
                        <input
                            type="checkbox"
                            checked={published}
                            onChange={(e) => setPublished(e.target.checked)}
                            disabled={!canEdit}
                            className="size-4 accent-[var(--color-primary)]"
                        />
                        <span className="text-sm text-foreground">{t('status.editor.published')}</span>
                    </label>
                </CardContent>

                {canEdit && (
                    <CardFooter>
                        <Button type="submit" disabled={saving}>
                            {saving ? t('common.saving') : t('common.saveChanges')}
                        </Button>
                    </CardFooter>
                )}
            </form>
        </Card>
    );
}
