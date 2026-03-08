import React, { useState, useEffect } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { api } from '../lib/api';
import { Card, CardHeader, CardBody, CardFooter } from '../components/ui/Card';
import { Button } from '../components/ui/Button';

/* ── Shared input class ── */
const inputClass =
  "bg-surface-0 border border-border-default rounded-[var(--radius-sm)] px-3 py-2 text-sm text-text-primary outline-none transition-all duration-[var(--duration-fast)] focus:border-border-focus focus:bg-surface-1 focus:shadow-[0_0_0_3px_rgba(99,102,241,0.15)] w-full placeholder:text-text-tertiary";

export const Settings = () => {
  const { agency, user, refreshProfile } = useAuth();
  const [formData, setFormData] = useState({ name: '', whatsapp_number: '' });
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState({ type: '', text: '' });

  useEffect(() => {
    setFormData({
      name: agency?.name || '',
      whatsapp_number: agency?.whatsapp_number || ''
    });
  }, [agency]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setMessage({ type: '', text: '' });
    setSaving(true);
    try {
      await api.auth.updateAgency({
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
    <div className="max-w-2xl space-y-6 animate-fade-in">
      {/* ── Page header ── */}
      <div>
        <h1 className="font-display text-[1.75rem] font-bold tracking-tight">Workspace Settings</h1>
        <p className="text-text-secondary text-sm mt-1">Manage your workspace profile and alert configurations.</p>
      </div>

      {/* ── Settings form ── */}
      <Card className="animate-slide-up">
        <form onSubmit={handleSubmit}>
          <CardHeader>
            <h2 className="font-display text-base font-semibold">Profile Information</h2>
          </CardHeader>

          <CardBody className="space-y-6">
            <div className="flex flex-col gap-1.5">
              <label className="text-[0.8125rem] font-medium text-text-secondary">Workspace Name</label>
              <input
                type="text"
                className={inputClass}
                value={formData.name}
                onChange={e => setFormData({ ...formData, name: e.target.value })}
                placeholder="Your workspace name"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label className="text-[0.8125rem] font-medium text-text-secondary">Admin Email</label>
              <input
                type="email"
                className={`${inputClass} cursor-not-allowed opacity-60`}
                value={user?.email || ''}
                readOnly
                disabled
              />
              <p className="text-xs text-text-tertiary">Bound to your login. Change email via your auth provider if needed.</p>
            </div>

            <div className="flex flex-col gap-1.5">
              <label className="text-[0.8125rem] font-medium text-text-secondary">WhatsApp Alert Number</label>
              <input
                type="text"
                className={inputClass}
                value={formData.whatsapp_number}
                onChange={e => setFormData({ ...formData, whatsapp_number: e.target.value })}
                placeholder="e.g. +966501234567"
              />
              <p className="text-xs text-text-tertiary">Number to receive incident alerts via WhatsApp. Use international format.</p>
            </div>

            {/* Feedback message */}
            {message.text && (
              <div className={`px-3.5 py-2.5 rounded-[var(--radius-sm)] text-[0.8125rem] border ${
                message.type === 'success'
                  ? 'bg-success-muted border-success/20 text-success'
                  : 'bg-danger-muted border-danger/20 text-danger'
              }`}>
                {message.text}
              </div>
            )}
          </CardBody>

          <CardFooter>
            <Button type="submit" loading={saving}>
              {saving ? 'Saving...' : 'Save changes'}
            </Button>
          </CardFooter>
        </form>
      </Card>
    </div>
  );
};
