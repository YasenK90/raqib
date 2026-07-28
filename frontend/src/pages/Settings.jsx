import React, { useState, useEffect } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { api } from '../lib/api';
import { PageHeader } from '@/components/ui/page-header';
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';

// DOSSIER CANARY (CLAUDE.md v2.2 Phase 2): validates the full foundation stack —
// tokens, fonts, shadcn restyles, @/ imports, Layout integration.
// Logic preserved verbatim: api.auth.updateWorkspace() + refreshProfile().

export const Settings = () => {
  const { workspace, user, refreshProfile } = useAuth();
  const [formData, setFormData] = useState({ name: '', whatsapp_number: '' });
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState({ type: '', text: '' });

  useEffect(() => {
    setFormData({
      name: workspace?.name || '',
      whatsapp_number: workspace?.whatsapp_number || ''
    });
  }, [workspace]);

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
      setMessage({ type: 'success', text: 'Settings saved.' });
    } catch (err) {
      setMessage({ type: 'danger', text: err.message || 'Failed to save settings.' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-2xl space-y-6">
      <PageHeader
        kicker="Workspace"
        title="Settings"
        sub="Manage your workspace profile and alert configurations."
      />

      <Card>
        <form onSubmit={handleSubmit}>
          <CardHeader>
            <CardTitle>Profile Information</CardTitle>
          </CardHeader>

          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="settings-name">Workspace Name</Label>
              <Input
                id="settings-name"
                type="text"
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                placeholder="Your workspace name"
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="settings-email">Admin Email</Label>
              <Input
                id="settings-email"
                type="email"
                className="cursor-not-allowed font-sans"
                value={user?.email || ''}
                readOnly
                disabled
              />
              <p className="text-sm text-muted-foreground">
                Bound to your login. Change email via your auth provider if needed.
              </p>
            </div>

            <div className="space-y-2">
              <Label htmlFor="settings-whatsapp">WhatsApp Alert Number</Label>
              <Input
                id="settings-whatsapp"
                type="text"
                value={formData.whatsapp_number}
                onChange={(e) => setFormData({ ...formData, whatsapp_number: e.target.value })}
                placeholder="e.g. +966501234567"
              />
              <p className="text-sm text-muted-foreground">
                Number to receive incident alerts via WhatsApp. Use international format.
              </p>
            </div>

            {message.text && (
              <Alert variant={message.type === 'success' ? 'success' : 'destructive'}>
                <AlertTitle>{message.type === 'success' ? 'Saved' : 'Error'}</AlertTitle>
                <AlertDescription>{message.text}</AlertDescription>
              </Alert>
            )}
          </CardContent>

          <CardFooter>
            <Button type="submit" disabled={saving}>
              {saving ? 'Saving…' : 'Save changes'}
            </Button>
          </CardFooter>
        </form>
      </Card>
    </div>
  );
};
