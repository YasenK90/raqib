import React, { useState, useEffect } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { api } from '../lib/api';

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
            <div className="page-header">
                <h1>Agency Settings</h1>
                <p>Manage your agency profile and alert configurations.</p>
            </div>

            <div className="glass-panel animate-slide-up">
                <h2 className="mb-6">Profile Information</h2>

                <form onSubmit={handleSubmit}>
                    <div className="space-y-6">
                        <div className="form-group">
                            <label className="form-label">Agency Name</label>
                            <input
                                type="text"
                                className="form-input"
                                value={formData.name}
                                onChange={e => setFormData({ ...formData, name: e.target.value })}
                                placeholder="Your agency name"
                            />
                        </div>

                        <div className="form-group">
                            <label className="form-label">Admin Email</label>
                            <input
                                type="email"
                                className="form-input cursor-not-allowed"
                                value={user?.email || ''}
                                readOnly
                                disabled
                                style={{ opacity: 0.7 }}
                            />
                            <p className="text-xs text-tertiary mt-1">Bound to your login. Change email via your auth provider if needed.</p>
                        </div>

                        <div className="form-group">
                            <label className="form-label">WhatsApp Alert Number</label>
                            <input
                                type="text"
                                className="form-input"
                                value={formData.whatsapp_number}
                                onChange={e => setFormData({ ...formData, whatsapp_number: e.target.value })}
                                placeholder="e.g. +966501234567"
                            />
                            <p className="text-xs text-tertiary mt-1">Number to receive incident alerts via WhatsApp. Use international format.</p>
                        </div>
                    </div>

                    {message.text && (
                        <div className={`alert alert-${message.type} mt-4`}>
                            {message.text}
                        </div>
                    )}

                    <div className="flex justify-end mt-8">
                        <button
                            type="submit"
                            className="btn btn-primary"
                            disabled={saving}
                        >
                            {saving ? 'Saving…' : 'Save changes'}
                        </button>
                    </div>
                </form>
            </div>
        </div>
    );
};
