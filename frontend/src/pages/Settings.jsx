import React, { useState, useEffect } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { AlertPreferences } from '../components/settings/AlertPreferences';
import { AlertDestinations } from '../components/settings/AlertDestinations';
import { AuditLog } from '../components/settings/AuditLog';
import { Appearance } from '../components/settings/Appearance';
import { StatusPageEditor } from '../components/settings/StatusPageEditor';
import { ApiKeys } from '../components/settings/ApiKeys';
import { OnCallSchedule } from '../components/settings/OnCallSchedule';
import { Heartbeats } from '../components/settings/Heartbeats';
import { useLocale } from '../contexts/LocaleContext';
import { api } from '../lib/api';
import { PageHeader } from '@/components/ui/page-header';
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { toast } from 'sonner';

// DOSSIER CANARY (CLAUDE.md v2.2 Phase 2): validates the full foundation stack —
// tokens, fonts, shadcn restyles, @/ imports, Layout integration.
// Logic preserved verbatim: api.auth.updateWorkspace() + refreshProfile().

export const Settings = () => {
  const { workspace, user, refreshProfile } = useAuth();
  const { locale, setLocale, t } = useLocale();
  const [formData, setFormData] = useState({ name: '', whatsapp_number: '' });
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState({ type: '', text: '' });
  const [wsLocale, setWsLocale] = useState('en');
  const [localeSaving, setLocaleSaving] = useState(false);

  useEffect(() => {
    setFormData({
      name: workspace?.name || '',
      whatsapp_number: workspace?.whatsapp_number || ''
    });
    setWsLocale(workspace?.locale || 'en');
  }, [workspace]);

  // Personal UI language. Optimistic in LocaleContext, so the interface
  // switches immediately and rolls back if the write fails.
  const handleLocaleChange = async (next) => {
    try {
      await setLocale(next);
      toast.success(t('settings.language.saved'));
    } catch {
      toast.error(t('settings.language.failed'));
    }
  };

  // Workspace notification language — governs emails and WhatsApp alerts sent
  // to the workspace address, NOT what this user sees. Deliberately a separate
  // control: one shared inbox cannot receive two languages.
  const handleWorkspaceLocaleChange = async (next) => {
    const previous = wsLocale;
    setWsLocale(next);
    setLocaleSaving(true);
    try {
      await api.auth.updateWorkspace({ locale: next });
      await refreshProfile();
      toast.success(t('settings.language.saved'));
    } catch {
      setWsLocale(previous);
      toast.error(t('settings.language.failed'));
    } finally {
      setLocaleSaving(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setMessage({ type: '', text: '' });
    setSaving(true);
    try {
      await api.auth.updateWorkspace({
        name: formData.name || undefined,
        whatsapp_number: formData.whatsapp_number || undefined
      });
      await refreshProfile();
      setMessage({ type: 'success', text: t('settings.saved') });
    } catch (err) {
      setMessage({ type: 'danger', text: err.message || t('settings.saveFailed') });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-2xl space-y-6">
      <PageHeader
        kicker={t('settings.kicker')}
        title={t('settings.title')}
        sub={t('settings.subtitle')}
      />

      <Card>
        <form onSubmit={handleSubmit}>
          <CardHeader>
            <CardTitle>{t('settings.profileInformation')}</CardTitle>
          </CardHeader>

          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="settings-name">{t('settings.workspaceName')}</Label>
              <Input
                id="settings-name"
                type="text"
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                placeholder={t('settings.placeholder.workspace')}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="settings-email">{t('settings.adminEmail')}</Label>
              <Input
                id="settings-email"
                type="email"
                dir="ltr"
                className="cursor-not-allowed text-start font-sans"
                value={user?.email || ''}
                readOnly
                disabled
              />
              <p className="text-sm text-muted-foreground">
                {t('settings.adminEmailHelp')}
              </p>
            </div>

            <div className="space-y-2">
              <Label htmlFor="settings-whatsapp">{t('settings.whatsappNumber')}</Label>
              <Input
                id="settings-whatsapp"
                type="text"
                value={formData.whatsapp_number}
                onChange={(e) => setFormData({ ...formData, whatsapp_number: e.target.value })}
                placeholder={t('settings.placeholder.whatsapp')}
              />
              <p className="text-sm text-muted-foreground">
                {t('settings.whatsappHelp')}
              </p>
            </div>

            {message.text && (
              <Alert variant={message.type === 'success' ? 'success' : 'destructive'}>
                <AlertTitle>
                  {message.type === 'success' ? t('common.saved') : t('common.error')}
                </AlertTitle>
                <AlertDescription>{message.text}</AlertDescription>
              </Alert>
            )}
          </CardContent>

          <CardFooter>
            <Button type="submit" disabled={saving}>
              {saving ? t('common.saving') : t('common.saveChanges')}
            </Button>
          </CardFooter>
        </form>
      </Card>

      {/* ── Language preferences ── */}
      <Card>
        <CardHeader>
          <CardTitle>{t('common.language')}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-6">
          {/* User UI locale */}
          <div className="space-y-2">
            <Label htmlFor="settings-ui-locale">{t('settings.language.label')}</Label>
            <Select value={locale} onValueChange={handleLocaleChange}>
              <SelectTrigger id="settings-ui-locale" className="w-48">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="en">English</SelectItem>
                <SelectItem value="ar">العربية</SelectItem>
              </SelectContent>
            </Select>
            <p className="text-sm text-muted-foreground">{t('settings.language.help')}</p>
          </div>

          {/* Workspace notification locale */}
          <div className="space-y-2">
            <Label htmlFor="settings-ws-locale">{t('settings.notificationLanguage.label')}</Label>
            <Select value={wsLocale} onValueChange={handleWorkspaceLocaleChange} disabled={localeSaving}>
              <SelectTrigger id="settings-ws-locale" className="w-48">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="en">English</SelectItem>
                <SelectItem value="ar">العربية</SelectItem>
              </SelectContent>
            </Select>
            <p className="text-sm text-muted-foreground">{t('settings.notificationLanguage.help')}</p>
          </div>
        </CardContent>
      </Card>

      {/* ── Alert preferences ── */}
      <AlertPreferences />

      {/* Where the Slack/Telegram channels deliver — see the toggles above. */}
      <AlertDestinations />

      {/* Theme choice — device preference, stored locally. */}
      <Appearance />

      {/* The public client-facing page — owner/admin edit, everyone views. */}
      <StatusPageEditor />

      {/* Public API credentials — owner/admin manage, shown once at creation. */}
      <ApiKeys />

      {/* What changed, who changed it — owner/admin. */}
      <AuditLog />

      {/* Weekly on-call rotation — widens the dispatch with personal copies. */}
      <OnCallSchedule />

      {/* Cron monitoring for the customer's own scheduled jobs. */}
      <Heartbeats />
    </div>
  );
};
