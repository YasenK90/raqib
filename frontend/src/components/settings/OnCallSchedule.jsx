import React, { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { api } from '../../lib/api';
import { useLocale } from '../../contexts/LocaleContext';
import { useAuth } from '../../contexts/AuthContext';
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

// ON-CALL SCHEDULE — one weekly rotation among workspace members. When
// enabled, the on-duty member's personal email/WhatsApp receive their own
// copies of every dispatch, on top of the workspace channels (enabling
// widens, never narrows). Members are saved denormalized (id + email +
// whatsapp) so the 3 AM rotation resolver never joins.

export function OnCallSchedule() {
    const { t } = useLocale();
    const { membership } = useAuth();
    const userRole = membership?.role || 'member';
    const canEdit = userRole === 'owner' || userRole === 'admin';

    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [enabled, setEnabled] = useState(false);
    const [startsAt, setStartsAt] = useState('');
    const [members, setMembers] = useState([]);   // roster from the API
    const [order, setOrder] = useState([]);       // ordered user_ids

    useEffect(() => {
        api.oncall.get()
            .then((res) => {
                setEnabled(res.schedule?.enabled ?? false);
                setStartsAt((res.schedule?.starts_at || new Date().toISOString()).slice(0, 10));
                setMembers(res.members || []);
                const saved = res.schedule?.members?.map(m => m.user_id) || [];
                const roster = (res.members || []).map(m => m.user_id);
                // Saved order first (only members still on the roster), then
                // any roster member the schedule doesn't include yet.
                setOrder([...saved.filter(id => roster.includes(id)), ...roster.filter(id => !saved.includes(id))]);
            })
            .catch(() => toast.error(t('errors.oncall.fetchFailed')))
            .finally(() => setLoading(false));
    }, []);

    function moveUp(userId) {
        setOrder((ids) => {
            const idx = ids.indexOf(userId);
            if (idx <= 0) return ids;
            const next = [...ids];
            [next[idx - 1], next[idx]] = [next[idx], next[idx - 1]];
            return next;
        });
    }

    async function handleSave(e) {
        e.preventDefault();
        setSaving(true);
        try {
            const byId = Object.fromEntries(members.map(m => [m.user_id, m]));
            const savedMembers = order.map(id => ({
                user_id: id,
                email: byId[id]?.email || '',
                whatsapp_number: byId[id]?.whatsapp_number ?? null,
            })).filter(m => m.email);

            const res = await api.oncall.update({
                enabled,
                members: savedMembers,
                starts_at: startsAt ? new Date(startsAt + 'T00:00:00Z').toISOString() : undefined,
            });
            setEnabled(res.schedule?.enabled ?? enabled);
            toast.success(t('oncall.saved'));
        } catch (err) {
            toast.error(err.message || t('errors.oncall.saveFailed'));
        } finally {
            setSaving(false);
        }
    }

    const byId = Object.fromEntries(members.map(m => [m.user_id, m]));

    return (
        <Card>
            <form onSubmit={handleSave}>
                <CardHeader>
                    <CardTitle>{t('oncall.title')}</CardTitle>
                </CardHeader>

                <CardContent className="space-y-6">
                    <p className="max-w-[600px] text-[0.9rem] leading-relaxed text-muted-foreground">
                        {t('oncall.subtitle')}
                    </p>

                    <label className="flex cursor-pointer items-center gap-3">
                        <input
                            type="checkbox"
                            checked={enabled}
                            onChange={(e) => setEnabled(e.target.checked)}
                            disabled={!canEdit}
                            className="size-4 accent-[var(--color-primary)]"
                        />
                        <span className="text-sm text-foreground">{t('oncall.enabled')}</span>
                    </label>

                    {enabled && (
                        <>
                            <div className="space-y-2">
                                <Label htmlFor="oncall-start">{t('oncall.rotationStart')}</Label>
                                <Input
                                    id="oncall-start"
                                    type="date"
                                    className="w-48"
                                    value={startsAt}
                                    onChange={(e) => setStartsAt(e.target.value)}
                                    disabled={!canEdit}
                                />
                                <p className="text-[0.8rem] text-muted-foreground">{t('oncall.rotationStartHelp')}</p>
                            </div>

                            <div className="space-y-2">
                                <Label>{t('oncall.rotationOrder')}</Label>
                                {order.length === 0 || members.length === 0 ? (
                                    <p className="text-[0.8rem] text-muted-foreground">{t('oncall.noMembers')}</p>
                                ) : (
                                    <ol className="space-y-1.5">
                                        {order.map((userId, i) => {
                                            const m = byId[userId];
                                            if (!m) return null;
                                            return (
                                                <li
                                                    key={userId}
                                                    className="flex items-center justify-between border border-border bg-card px-4 py-2"
                                                >
                                                    <div className="min-w-0">
                                                        <span dir="ltr" className="block truncate text-sm text-foreground">{m.email}</span>
                                                        {m.whatsapp_number && (
                                                            <span dir="ltr" className="font-mono text-[0.75rem] text-muted-foreground">{m.whatsapp_number}</span>
                                                        )}
                                                    </div>
                                                    <div className="flex items-center gap-2">
                                                        {i > 0 && canEdit && (
                                                            <Button type="button" variant="ghost" size="sm" onClick={() => moveUp(userId)}>
                                                                ↑
                                                            </Button>
                                                        )}
                                                        <span className="font-mono text-[0.6875rem] uppercase tracking-(--tracking-badge) text-muted-foreground">
                                                            {t('oncall.week', { n: i + 1 })}
                                                        </span>
                                                    </div>
                                                </li>
                                            );
                                        })}
                                    </ol>
                                )}
                                <p className="text-[0.8rem] text-muted-foreground">{t('oncall.orderHelp')}</p>
                            </div>
                        </>
                    )}
                </CardContent>

                {canEdit && (
                    <CardFooter>
                        <Button type="submit" disabled={saving || loading}>
                            {saving ? t('common.saving') : t('oncall.save')}
                        </Button>
                    </CardFooter>
                )}
            </form>
        </Card>
    );
}
