import React, { useState } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { api } from '../lib/api';

export const Billing = () => {
    const { agency, user } = useAuth();
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');

    const handleUpgrade = async () => {
        setLoading(true);
        setError('');
        try {
            const data = await api.billing.checkout({
                agency_id: agency.id,
                email: user.email,
                name: agency.name
            });
            // Redirect out to Tap Payments checkout
            if (data.checkout_url) {
                window.location.href = data.checkout_url;
            }
        } catch (err) {
            setError('Unable to initiate checkout. Please try again.');
            setLoading(false);
        }
    };

    const statusColors = {
        active: 'text-success',
        trialing: 'text-warning',
        past_due: 'text-danger',
        canceled: 'text-text-muted'
    };

    return (
        <div className="max-w-4xl space-y-8">
            <div>
                <h1 className="text-2xl font-bold mb-1">Billing & Limits</h1>
                <p className="text-text-muted">Manage your subscription and agency limits.</p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="glass-panel">
                    <h2 className="text-lg font-bold mb-6">Current Plan</h2>

                    <div className="space-y-4 mb-8">
                        <div className="flex justify-between pb-4 border-b border-surface-border">
                            <span className="text-text-muted">Plan Tier</span>
                            <span className="font-medium capitalize">{agency?.plan_tier}</span>
                        </div>
                        <div className="flex justify-between pb-4 border-b border-surface-border">
                            <span className="text-text-muted">Status</span>
                            <span className={`font-medium capitalize ${statusColors[agency?.subscription_status] || 'text-white'}`}>
                                {agency?.subscription_status}
                            </span>
                        </div>
                        <div className="flex justify-between pb-4 border-b border-surface-border">
                            <span className="text-text-muted">Domain Limit</span>
                            <span className="font-medium">{agency?.max_domains} domains</span>
                        </div>
                    </div>

                    {error && <div className="mb-4 text-sm text-danger">{error}</div>}

                    {agency?.plan_tier === 'starter' && (
                        <button
                            onClick={handleUpgrade}
                            disabled={loading}
                            className="w-full btn btn-primary flex justify-center py-3"
                        >
                            {loading ? 'Processing...' : 'Upgrade to Professional — $49/mo'}
                        </button>
                    )}
                </div>

                <div className="glass-panel bg-accent-primary/5 border-accent-primary/20">
                    <div className="flex items-center gap-3 mb-4">
                        <div className="p-2 rounded bg-accent-primary/10 text-accent-primary">
                            <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M13 10V3L4 14h7v7l9-11h-7z" /></svg>
                        </div>
                        <h2 className="text-lg font-bold text-accent-primary">Professional Plan</h2>
                    </div>

                    <p className="text-sm text-text-muted mb-6">Upgrade your agency to unlock higher limits and premium features tailored for MENA agencies.</p>

                    <ul className="space-y-3 text-sm mb-8">
                        <li className="flex items-center gap-2">
                            <svg className="w-4 h-4 text-success" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M5 13l4 4L19 7" /></svg>
                            Up to 50 monitored domains
                        </li>
                        <li className="flex items-center gap-2">
                            <svg className="w-4 h-4 text-success" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M5 13l4 4L19 7" /></svg>
                            Instant WhatsApp Alerts to your phone
                        </li>
                        <li className="flex items-center gap-2">
                            <svg className="w-4 h-4 text-success" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M5 13l4 4L19 7" /></svg>
                            White-labeled Weekly PDF Reports
                        </li>
                        <li className="flex items-center gap-2">
                            <svg className="w-4 h-4 text-success" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M5 13l4 4L19 7" /></svg>
                            1-minute monitoring intervals
                        </li>
                    </ul>
                </div>
            </div>
        </div>
    );
};
