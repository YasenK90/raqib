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
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { DataTable } from '@/components/ui/data-table';

// API KEYS — credentials for the public API (/api/v1). The raw key is shown
// exactly once, at creation (only a hash is stored); revocation is immediate.

export function ApiKeys() {
    const { t } = useLocale();
    const { membership } = useAuth();
    const userRole = membership?.role || 'member';
    const canEdit = userRole === 'owner' || userRole === 'admin';

    const [loading, setLoading] = useState(true);
    const [keys, setKeys] = useState([]);
    const [name, setName] = useState('');
    const [creating, setCreating] = useState(false);
    const [createdRaw, setCreatedRaw] = useState(null);
    const [revoking, setRevoking] = useState(null);
    const [error, setError] = useState(null);

    async function loadKeys() {
        try {
            const res = await api.keys.list();
            setKeys(res.keys || []);
            setError(null);
        } catch {
            setError('apiKeys.loadFailed');
        } finally {
            setLoading(false);
        }
    }

    useEffect(() => { loadKeys(); }, []);

    async function handleCreate(e) {
        e.preventDefault();
        if (!name.trim() || creating) return;
        setCreating(true);
        try {
            const res = await api.keys.create({ name: name.trim() });
            setCreatedRaw(res.rawKey);
            setName('');
            await loadKeys();
        } catch (err) {
            toast.error(err.message || t('apiKeys.createFailed'));
        } finally {
            setCreating(false);
        }
    }

    async function handleRevoke(keyId) {
        if (revoking) return;
        setRevoking(keyId);
        try {
            await api.keys.revoke(keyId);
            setKeys(keys.filter(k => k.id !== keyId));
        } catch (err) {
            toast.error(err.message || t('apiKeys.revokeFailed'));
        } finally {
            setRevoking(null);
        }
    }

    const columns = [
        { key: 'name', header: t('apiKeys.col.name'), render: (k) => <span className="text-foreground">{k.name}</span> },
        {
            key: 'prefix', header: t('apiKeys.col.key'),
            render: (k) => <span dir="ltr" className="font-mono text-[0.8rem] text-muted-foreground">{k.prefix}…</span>,
        },
        {
            key: 'last_used_at', header: t('apiKeys.col.lastUsed'),
            render: (k) => (
                <span className="font-mono text-[0.8rem] text-muted-foreground">
                    {k.last_used_at ? new Date(k.last_used_at).toLocaleString() : t('apiKeys.never')}
                </span>
            ),
        },
        {
            key: 'actions', header: '', className: 'text-end',
            render: (k) => (
                <Button
                    variant="ghost"
                    size="sm"
                    className="text-destructive hover:text-destructive"
                    disabled={revoking === k.id}
                    onClick={() => handleRevoke(k.id)}
                >
                    {t('apiKeys.revoke')}
                </Button>
            ),
        },
    ];

    return (
        <Card>
            <CardHeader>
                <CardTitle>{t('apiKeys.title')}</CardTitle>
            </CardHeader>

            <CardContent className="space-y-6">
                <p className="max-w-[600px] text-[0.9rem] leading-relaxed text-muted-foreground">
                    {t('apiKeys.subtitle')}
                </p>

                {createdRaw && (
                    <Alert className="border-status-warning">
                        <AlertTitle>{t('apiKeys.copyNow')}</AlertTitle>
                        <AlertDescription className="space-y-2">
                            <p>{t('apiKeys.copyNowBody')}</p>
                            <code dir="ltr" className="block overflow-x-auto border border-border bg-background px-3 py-2 font-mono text-[0.75rem] text-foreground">
                                {createdRaw}
                            </code>
                            <Button variant="secondary" size="sm" onClick={() => setCreatedRaw(null)}>
                                {t('apiKeys.doneCopying')}
                            </Button>
                        </AlertDescription>
                    </Alert>
                )}

                {error ? (
                    <Alert variant="destructive">
                        <AlertTitle>{t('common.fetchFailed')}</AlertTitle>
                        <AlertDescription>{t(error)}</AlertDescription>
                    </Alert>
                ) : loading ? (
                    <Skeleton className="h-24 w-full" />
                ) : keys.length === 0 ? (
                    <p className="text-sm text-muted-foreground">{t('apiKeys.empty')}</p>
                ) : (
                    <DataTable
                        columns={columns}
                        rows={keys}
                        loading={false}
                        rowKey="id"
                    />
                )}

                {canEdit && (
                    <form onSubmit={handleCreate} className="flex flex-wrap items-end gap-3 border-t border-border pt-4">
                        <div className="space-y-2">
                            <Label htmlFor="api-key-name">{t('apiKeys.newName')}</Label>
                            <Input
                                id="api-key-name"
                                value={name}
                                onChange={(e) => setName(e.target.value)}
                                placeholder={t('apiKeys.namePlaceholder')}
                                className="w-64"
                                maxLength={80}
                                required
                            />
                        </div>
                        <Button type="submit" disabled={creating || !name.trim()}>
                            {creating ? t('common.saving') : t('apiKeys.create')}
                        </Button>
                    </form>
                )}
            </CardContent>
        </Card>
    );
}
