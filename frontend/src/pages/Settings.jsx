import React, { useState } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { supabase } from '../lib/supabase'; // Using supabase client for profile update directly since we didn't write an API wrapper for agency profile updates yet, though in a real app we'd route this through backend. For demo purposes, we just show a static view or direct insert for now. Let's make it a read-only view of the agency info for the V1 to avoid adding backend scope creep.

export const Settings = () => {
    const { agency, user } = useAuth();

    return (
        <div className="max-w-2xl space-y-6">
            <div>
                <h1 className="text-2xl font-bold mb-1">Agency Settings</h1>
                <p className="text-text-muted">Manage your agency profile and alert configurations.</p>
            </div>

            <div className="glass-panel">
                <h2 className="text-lg font-bold mb-6">Profile Information</h2>

                <div className="space-y-6">
                    <div className="form-group">
                        <label className="form-label">Agency Name</label>
                        <input type="text" className="form-input bg-surface border-none cursor-not-allowed" value={agency?.name || ''} readOnly disabled />
                    </div>

                    <div className="form-group">
                        <label className="form-label">Admin Email</label>
                        <input type="email" className="form-input bg-surface border-none cursor-not-allowed" value={user?.email || ''} readOnly disabled />
                        <p className="text-xs text-text-muted mt-1">Bound to your master login.</p>
                    </div>

                    <div className="form-group">
                        <label className="form-label">WhatsApp Alert Number</label>
                        <input type="text" className="form-input bg-surface border-none cursor-not-allowed" value={agency?.whatsapp_number || 'Not configured'} readOnly disabled />
                        <p className="text-xs text-text-muted mt-1">Please contact support to register a verified WhatsApp recipient number.</p>
                    </div>
                </div>

                <div className="mt-8 pt-6 border-t border-surface-border text-sm text-text-muted">
                    Profile updates are currently restricted in the dashboard. Please contact system admin to update billing details or WhatsApp numbers.
                </div>
            </div>
        </div>
    );
};
