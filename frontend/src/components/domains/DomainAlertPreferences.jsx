import React, { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { api } from '../../lib/api';
import { useLocale } from '../../contexts/LocaleContext';
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
    Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';

// PER-DOMAIN ALERT OVERRIDES — the domain page's counterpart to the workspace
// card in Settings. The backend shallow-merges this object over the workspace
// prefs, so a partial override touches only the fields present: the UI saves
// exactly the fields this card shows and nothing else, and unknown-to-user
// fields stay inherited.
//
// alert_prefs = null means "inherit everything" — the default, and what the
// card saves when the operator switches back.

const SEVERITIES = ['low', 'medium', 'high', 'critical'];

function Toggle({ id, checked, onChange, label, help }) {
    return (
        <div className="space-y-1">
            <div className="flex items-center gap-3">
                <input
                    id={id}
                    type="checkbox"
                    checked={checked}
                    onChange={(e) => onChange(e.target.checked)}
                    className="size-4 accent-[var(--color-primary)]"
                />
                <Label htmlFor={id} className="cursor-pointer">{label}</Label>
            </div>
            {help && <p className="ms-7 text-[0.8rem] text-muted-foreground">{help}</p>}
        </div>
    );
}

export function DomainAlertPreferences({ domain, onSaved }) {
    const { t } = useLocale();

    const [override, setOverride] = useState(false);
    const [prefs, setPrefs] = useState({ email: true, whatsapp: true, min_severity: 'low', quiet_hours: null });
    const [quietEnabled, setQuietEnabled] = useState(false);
    const [saving, setSaving] = useState(false);

    useEffect(() => {
        const stored = domain?.alert_prefs || null;
        setOverride(!!stored);
        setPrefs({
            email: true,
            whatsapp: true,
            min_severity: 'low',
            quiet_hours: null,
            ...stored,
        });
        setQuietEnabled(!!stored?.quiet_hours);
    }, [domain]);

    const quiet = prefs.quiet_hours || { start: '22:00', end: '07:00', timezone: 'Asia/Dubai' };

    function setQuiet(patch) {
        setPrefs((p) => ({ ...p, quiet_hours: { ...quiet, ...patch } }));
    }

    async function handleSave(e) {
        e.preventDefault();
        setSaving(true);
        try {
            await api.domains.update(domain.id, {
                // null = clear the override and inherit again. The backend
                // shallow-merges an object over the workspace prefs, so the
                // object only ever carries the fields this card owns.
                alert_prefs: override
                    ? {
                        email: prefs.email,
                        whatsapp: prefs.whatsapp,
                        min_severity: prefs.min_severity,
                        quiet_hours: quietEnabled ? quiet : null,
                    }
                    : null,
            });
            toast.success(t('domains.alertPrefs.saved'));
            onSaved?.();
        } catch (err) {
            toast.error(err.message || t('alerts.saveFailed'));
        } finally {
            setSaving(false);
        }
    }

    return (
        <Card>
            <form onSubmit={handleSave}>
                <CardHeader>
                    <CardTitle>{t('domains.alertPrefs.title')}</CardTitle>
                </CardHeader>

                <CardContent className="space-y-6">
                    <p className="max-w-[600px] text-[0.9rem] leading-relaxed text-muted-foreground">
                        {t('domains.alertPrefs.subtitle')}
                    </p>

                    <fieldset className="space-y-3">
                        <legend className="font-mono text-[0.6875rem] uppercase tracking-(--tracking-badge) text-muted-foreground">
                            {t('domains.alertPrefs.inherit')}
                        </legend>
                        <Toggle
                            id="domain-alerts-inherit"
                            checked={!override}
                            onChange={(v) => setOverride(!v)}
                            label={t('domains.alertPrefs.inherit')}
                            help={t('domains.alertPrefs.inheritHelp')}
                        />
                    </fieldset>

                    {override && (
                        <>
                            <fieldset className="space-y-3">
                                <legend className="font-mono text-[0.6875rem] uppercase tracking-(--tracking-badge) text-muted-foreground">
                                    {t('domains.alertPrefs.override')}
                                </legend>
                                <p className="text-[0.8rem] text-muted-foreground">
                                    {t('domains.alertPrefs.overrideHelp')}
                                </p>

                                <Toggle
                                    id="domain-alerts-email"
                                    checked={prefs.email !== false}
                                    onChange={(v) => setPrefs({ ...prefs, email: v })}
                                    label={t('alerts.channel.email')}
                                />
                                <Toggle
                                    id="domain-alerts-whatsapp"
                                    checked={prefs.whatsapp !== false}
                                    onChange={(v) => setPrefs({ ...prefs, whatsapp: v })}
                                    label={t('alerts.channel.whatsapp')}
                                />

                                <div className="space-y-2">
                                    <Label htmlFor="domain-alerts-severity">{t('alerts.minSeverity')}</Label>
                                    <Select
                                        value={prefs.min_severity}
                                        onValueChange={(v) => setPrefs({ ...prefs, min_severity: v })}
                                    >
                                        <SelectTrigger id="domain-alerts-severity" className="w-[200px]">
                                            <SelectValue />
                                        </SelectTrigger>
                                        <SelectContent>
                                            {SEVERITIES.map((s) => (
                                                <SelectItem key={s} value={s}>
                                                    {t(`incidents.severity.${s}`)}
                                                </SelectItem>
                                            ))}
                                        </SelectContent>
                                    </Select>
                                </div>

                                <Toggle
                                    id="domain-alerts-quiet"
                                    checked={quietEnabled}
                                    onChange={setQuietEnabled}
                                    label={t('alerts.quietHours.enable')}
                                />

                                {quietEnabled && (
                                    <div className="ms-7 flex flex-wrap gap-4">
                                        <div className="space-y-2">
                                            <Label htmlFor="domain-quiet-from">{t('alerts.quietHours.from')}</Label>
                                            <Input id="domain-quiet-from" type="time" className="w-[140px]"
                                                value={quiet.start}
                                                onChange={(e) => setQuiet({ start: e.target.value })} />
                                        </div>
                                        <div className="space-y-2">
                                            <Label htmlFor="domain-quiet-to">{t('alerts.quietHours.to')}</Label>
                                            <Input id="domain-quiet-to" type="time" className="w-[140px]"
                                                value={quiet.end}
                                                onChange={(e) => setQuiet({ end: e.target.value })} />
                                        </div>
                                        <div className="space-y-2">
                                            <Label htmlFor="domain-quiet-tz">{t('maintenance.timezone')}</Label>
                                            <Input id="domain-quiet-tz" dir="ltr" className="w-[200px]"
                                                value={quiet.timezone || ''}
                                                onChange={(e) => setQuiet({ timezone: e.target.value })} />
                                        </div>
                                    </div>
                                )}
                            </fieldset>
                        </>
                    )}
                </CardContent>

                <CardFooter>
                    <Button type="submit" disabled={saving}>
                        {saving ? t('common.saving') : t('common.saveChanges')}
                    </Button>
                </CardFooter>
            </form>
        </Card>
    );
}
