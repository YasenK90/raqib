import React from 'react';
import { useAuth } from '../contexts/AuthContext';

export const Settings = () => {
    const { agency, user } = useAuth();

    return (
        <div className="max-w-2xl space-y-6 animate-fade-in">
            <div className="page-header">
                <h1>Agency Settings</h1>
                <p>Manage your agency profile and alert configurations.</p>
            </div>

            <div className="glass-panel animate-slide-up">
                <h2 className="mb-6">Profile Information</h2>

                <div className="space-y-6">
                    <div className="form-group">
                        <label className="form-label">Agency Name</label>
                        <input
                            type="text"
                            className="form-input cursor-not-allowed"
                            value={agency?.name || ''}
                            readOnly
                            disabled
                            style={{ opacity: 0.7 }}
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
                        <p className="text-xs text-tertiary mt-1">Bound to your master login.</p>
                    </div>

                    <div className="form-group">
                        <label className="form-label">WhatsApp Alert Number</label>
                        <input
                            type="text"
                            className="form-input cursor-not-allowed"
                            value={agency?.whatsapp_number || 'Not configured'}
                            readOnly
                            disabled
                            style={{ opacity: 0.7 }}
                        />
                        <p className="text-xs text-tertiary mt-1">Please contact support to register a verified WhatsApp recipient number.</p>
                    </div>
                </div>

                <div className="border-t mt-8" style={{ paddingTop: '1.5rem' }}>
                    <p className="text-sm text-tertiary">
                        Profile updates are currently restricted in the dashboard. Please contact system admin to update billing details or WhatsApp numbers.
                    </p>
                </div>
            </div>
        </div>
    );
};
