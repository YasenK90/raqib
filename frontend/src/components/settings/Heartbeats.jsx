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
import { Badge } from '@/components/ui/badge';
import { DataTable } from '@/components/ui/data-table';

// HEARTBEATS — cron monitoring for the customer's own scheduled jobs. Each
// heartbeat has a ping URL their job calls after every successful run; when
// pings stop arriving past period + grace, a heartbeat_missed incident opens
// and notifies like any other. Status shown here is client-side derived from
// last_ping_at — the authoritative sweep runs in the worker.

export function Heartbeats() {
    const { t } = useLocale();
    const { membership } = useAuth();
    const userRole = membership?.role || 'member';
    const canEdit = userRole === 'owner' || userRole === 'admin';

    const [loading, setLoading] = useState(true);
    const [heartbeats, setHeartbeats] = useState([]);
    const [name, setName] = useState('');
    const [creating, setCreating] = useState(false);
    const [createdPingUrl, setCreatedPingUrl] = useState(null);

    useEffect(() => {
        loadHeartbeats();
    }, []);

    function loadHeartbeats() {
        api.heartbeats.list()
            .then((res) => setHeartbeats(res.heartbeats || []))
            .catch(() => toast.error(t('errors.heartbeats.fetchFailed')))
            .finally(() => setLoading(false));
    }

    async function handleCreate(e) {
        e.preventDefault();
        if (!name.trim() || creating) return;
        setCreating(true);
        try {
            const res = await api.heartbeats.create({ name: name.trim(), period_s: 3600, grace_s: 600 });
            setCreatedPingUrl(res.pingUrl);
            setName('');
            loadHeartbeats();
        } catch (err) {
            toast.error(err.message || t('errors.heartbeats.createFailed'));
        } finally {
            setCreating(false);
        }
    }

    function statusOf(hb) {
        if (!hb.is_active) return { label: t('domains.status.paused'), variant: 'pending' };
        const deadline = hb.last_ping_at
            ? new Date(hb.last_ping_at).getTime() + (hb.period_s + hb.grace_s) * 1000
            : null;
        return deadline && Date.now() > deadline
            ? { label: t('heartbeats.late'), variant: 'down' }
            : { label: t('heartbeats.healthy'), variant: 'success' };
    }

    const columns = [
        { key: 'name', header: t('heartbeats.col.name'), render: (hb) => <span className="text-foreground">{hb.name}</span> },
        {
            key: 'prefix', header: t('heartbeats.col.token'),
            render: (hb) => <span dir="ltr" className="font-mono text-[0.8rem] text-muted-foreground">{hb.prefix}…</span>,
        },
        {
            key: 'last_ping_at', header: t('heartbeats.col.lastPing'),
            render: (hb) => (
                <span className="font-mono text-[0.8rem] text-muted-foreground">
                    {hb.last_ping_at ? new Date(hb.last_ping_at).toLocaleString() : t('heartbeats.never')}
                </span>
            ),
        },
        {
            key: 'status', header: t('common.status'),
            render: (hb) => {
                const s = statusOf(hb);
                return <Badge variant={s.variant}>{s.label}</Badge>;
            },
        },
    ];

    return (
        <Card>
            <CardHeader>
                <CardTitle>{t('heartbeats.title')}</CardTitle>
            </CardHeader>

            <CardContent className="space-y-6">
                <p className="max-w-[600px] text-[0.9rem] leading-relaxed text-muted-foreground">
                    {t('heartbeats.subtitle')}
                </p>

                {createdPingUrl && (
                    <div className="space-y-2 border border-status-warning bg-status-warning/5 p-4">
                        <p className="text-sm font-semibold text-foreground">{t('heartbeats.copyNow')}</p>
                        <p className="text-[0.8rem] text-muted-foreground">{t('heartbeats.copyNowBody')}</p>
                        <code dir="ltr" className="block overflow-x-auto border border-border bg-background px-3 py-2 font-mono text-[0.75rem] text-foreground">
                            POST {createdPingUrl}
                        </code>
                        <Button variant="secondary" size="sm" onClick={() => setCreatedPingUrl(null)}>
                            {t('apiKeys.doneCopying')}
                        </Button>
                    </div>
                )}

                {loading ? (
                    <Skeleton className="h-24 w-full" />
                ) : heartbeats.length === 0 ? (
                    <p className="text-sm text-muted-foreground">{t('heartbeats.empty')}</p>
                ) : (
                    <DataTable columns={columns} rows={heartbeats} loading={false} rowKey="id" />
                )}

                {canEdit && (
                    <form onSubmit={handleCreate} className="flex flex-wrap items-end gap-3 border-t border-border pt-4">
                        <div className="space-y-2">
                            <Label htmlFor="heartbeat-name">{t('heartbeats.newName')}</Label>
                            <Input
                                id="heartbeat-name"
                                value={name}
                                onChange={(e) => setName(e.target.value)}
                                placeholder={t('heartbeats.namePlaceholder')}
                                className="w-64"
                                maxLength={80}
                                required
                            />
                        </div>
                        <Button type="submit" disabled={creating || !name.trim()}>
                            {creating ? t('common.saving') : t('heartbeats.create')}
                        </Button>
                    </form>
                )}
            </CardContent>
        </Card>
    );
}
