import React, { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { api } from '../../lib/api';
import { useLocale } from '../../contexts/LocaleContext';
import { useAuth } from '../../contexts/AuthContext';
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
    Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';

// Workspace-level alert defaults. Domains inherit these and may override
// individual fields, which is a per-domain concern and lives on the domain page.
//
// Deliberately not offered here: a way to disable recovery notifications. The
// policy layer never suppresses them, because withholding "it is fixed" leaves an
// operator believing a site is still down — a setting for that would be a setting
// for being misinformed.

const SEVERITIES = ['low', 'medium', 'high', 'critical'];

const DEFAULTS = {
    email: true,
    whatsapp: true,
    slack: true,
    telegram: true,
    webhook: true,
    min_severity: 'low',
    quiet_hours: null,
};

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

export function AlertPreferences() {
    const { t } = useLocale();
    const { workspace, refreshProfile } = useAuth();

    const [prefs, setPrefs] = useState(DEFAULTS);
    const [quietEnabled, setQuietEnabled] = useState(false);
    const [saving, setSaving] = useState(false);

    useEffect(() => {
        const stored = workspace?.alert_prefs || {};
        setPrefs({ ...DEFAULTS, ...stored });
        setQuietEnabled(!!stored.quiet_hours);
    }, [workspace]);

    const quiet = prefs.quiet_hours || { start: '22:00', end: '07:00', timezone: 'Asia/Dubai' };

    function setQuiet(patch) {
        setPrefs((p) => ({ ...p, quiet_hours: { ...quiet, ...patch } }));
    }

    async function handleSave(e) {
        e.preventDefault();
        setSaving(true);
        try {
            await api.auth.updateWorkspace({
                alert_prefs: {
                    email: prefs.email,
                    whatsapp: prefs.whatsapp,
                    slack: prefs.slack,
                    telegram: prefs.telegram,
                    webhook: prefs.webhook,
                    min_severity: prefs.min_severity,
                    // Explicit null clears it server-side rather than leaving a
                    // half-configured range behind.
                    quiet_hours: quietEnabled ? quiet : null,
                },
            });
            toast.success(t('alerts.saved'));
            await refreshProfile();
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
                    <CardTitle>{t('alerts.title')}</CardTitle>
                </CardHeader>

                <CardContent className="space-y-6">
                    <p className="max-w-[600px] text-[0.9rem] leading-relaxed text-muted-foreground">
                        {t('alerts.subtitle')}
                    </p>

                    <fieldset className="space-y-3">
                        <legend className="font-mono text-[0.6875rem] uppercase tracking-(--tracking-badge) text-muted-foreground">
                            {t('alerts.channels')}
                        </legend>
                        <Toggle
                            id="alerts-email"
                            checked={prefs.email !== false}
                            onChange={(v) => setPrefs({ ...prefs, email: v })}
                            label={t('alerts.channel.email')}
                        />
                        <Toggle
                            id="alerts-whatsapp"
                            checked={prefs.whatsapp !== false}
                            onChange={(v) => setPrefs({ ...prefs, whatsapp: v })}
                            label={t('alerts.channel.whatsapp')}
                            help={t('alerts.channel.whatsappHelp')}
                        />
                        <Toggle
                            id="alerts-slack"
                            checked={prefs.slack !== false}
                            onChange={(v) => setPrefs({ ...prefs, slack: v })}
                            label={t('alerts.channel.slack')}
                            help={t('alerts.channel.slackHelp')}
                        />
                        <Toggle
                            id="alerts-telegram"
                            checked={prefs.telegram !== false}
                            onChange={(v) => setPrefs({ ...prefs, telegram: v })}
                            label={t('alerts.channel.telegram')}
                            help={t('alerts.channel.telegramHelp')}
                        />
                        <Toggle
                            id="alerts-webhook"
                            checked={prefs.webhook !== false}
                            onChange={(v) => setPrefs({ ...prefs, webhook: v })}
                            label={t('alerts.channel.webhook')}
                            help={t('alerts.channel.webhookHelp')}
                        />
                    </fieldset>

                    <div className="space-y-2">
                        <Label htmlFor="alerts-severity">{t('alerts.minSeverity')}</Label>
                        <Select
                            value={prefs.min_severity}
                            onValueChange={(v) => setPrefs({ ...prefs, min_severity: v })}
                        >
                            <SelectTrigger id="alerts-severity" className="w-[200px]">
                                <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                                {SEVERITIES.map((s) => (
                                    <SelectItem key={s} value={s}>
                                        {t(`incidents.severity.${s === 'low' ? 'low' : s}`)}
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                        <p className="text-[0.8rem] text-muted-foreground">{t('alerts.minSeverityHelp')}</p>
                    </div>

                    <fieldset className="space-y-3">
                        <legend className="font-mono text-[0.6875rem] uppercase tracking-(--tracking-badge) text-muted-foreground">
                            {t('alerts.quietHours')}
                        </legend>
                        <Toggle
                            id="alerts-quiet"
                            checked={quietEnabled}
                            onChange={setQuietEnabled}
                            label={t('alerts.quietHours.enable')}
                        />

                        {quietEnabled && (
                            <div className="ms-7 space-y-4">
                                <div className="flex flex-wrap gap-4">
                                    <div className="space-y-2">
                                        <Label htmlFor="quiet-from">{t('alerts.quietHours.from')}</Label>
                                        <Input id="quiet-from" type="time" className="w-[140px]"
                                            value={quiet.start}
                                            onChange={(e) => setQuiet({ start: e.target.value })} />
                                    </div>
                                    <div className="space-y-2">
                                        <Label htmlFor="quiet-to">{t('alerts.quietHours.to')}</Label>
                                        <Input id="quiet-to" type="time" className="w-[140px]"
                                            value={quiet.end}
                                            onChange={(e) => setQuiet({ end: e.target.value })} />
                                    </div>
                                    <div className="space-y-2">
                                        <Label htmlFor="quiet-tz">{t('maintenance.timezone')}</Label>
                                        <Input id="quiet-tz" dir="ltr" className="w-[200px]"
                                            value={quiet.timezone || ''}
                                            onChange={(e) => setQuiet({ timezone: e.target.value })} />
                                    </div>
                                </div>

                                <Toggle
                                    id="quiet-override"
                                    checked={!!quiet.override_critical}
                                    onChange={(v) => setQuiet({ override_critical: v })}
                                    label={t('alerts.quietHours.overrideCritical')}
                                    help={t('alerts.quietHours.overrideHelp')}
                                />
                            </div>
                        )}
                    </fieldset>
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
