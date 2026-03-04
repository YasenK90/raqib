import React, { useState } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { api } from '../lib/api';

const CheckIcon = () => (
    <svg style={{ width: '16px', height: '16px', flexShrink: 0 }} fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M5 13l4 4L19 7" />
    </svg>
);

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
            if (data.checkout_url) {
                window.location.href = data.checkout_url;
            }
        } catch (err) {
            setError('Unable to initiate checkout. Please try again.');
            setLoading(false);
        }
    };

    const statusColor = {
        active: 'text-success',
        trialing: 'text-warning',
        past_due: 'text-danger',
        canceled: 'text-tertiary'
    };

    return (
        <div className="max-w-4xl space-y-8 animate-fade-in">
            <div className="page-header">
                <h1>Billing & Limits</h1>
                <p>Manage your subscription and agency limits.</p>
            </div>

            <div className="grid grid-cols-1 md-grid-cols-2 gap-6">
                {/* Current Plan */}
                <div className="glass-panel animate-slide-up">
                    <h2 className="mb-6">Current Plan</h2>
                    <div className="space-y-4 mb-8">
                        <div className="flex justify-between pb-4 border-b">
                            <span className="text-secondary">Plan Tier</span>
                            <span className="font-medium capitalize">{agency?.plan_tier}</span>
                        </div>
                        <div className="flex justify-between pb-4 border-b">
                            <span className="text-secondary">Status</span>
                            <span className={`font-medium capitalize ${statusColor[agency?.subscription_status] || ''}`}>
                                {agency?.subscription_status}
                            </span>
                        </div>
                        <div className="flex justify-between pb-4 border-b">
                            <span className="text-secondary">Domain Limit</span>
                            <span className="font-medium">{agency?.max_domains} domains</span>
                        </div>
                    </div>

                    {error && <div className="alert alert-danger mb-4">{error}</div>}

                    {agency?.plan_tier === 'starter' && (
                        <button
                            id="upgrade-btn"
                            onClick={handleUpgrade}
                            disabled={loading}
                            className="btn btn-primary w-full"
                            style={{ padding: '0.75rem 1rem' }}
                        >
                            {loading ? 'Processing...' : 'Upgrade to Professional — $49/mo'}
                        </button>
                    )}
                </div>

                {/* Professional Plan Card */}
                <div className="plan-card featured animate-slide-up stagger-1">
                    <div className="flex items-center gap-3 mb-4">
                        <div className="stat-icon purple">
                            <svg style={{ width: '18px', height: '18px' }} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M13 10V3L4 14h7v7l9-11h-7z" />
                            </svg>
                        </div>
                        <h2 className="text-accent" style={{ margin: 0 }}>Professional Plan</h2>
                    </div>

                    <p className="text-sm text-secondary mb-6">Upgrade your agency to unlock higher limits and premium features tailored for MENA agencies.</p>

                    <div className="space-y-3 mb-8">
                        <div className="feature-check">
                            <CheckIcon />
                            Up to 50 monitored domains
                        </div>
                        <div className="feature-check">
                            <CheckIcon />
                            Instant WhatsApp Alerts to your phone
                        </div>
                        <div className="feature-check">
                            <CheckIcon />
                            White-labeled Weekly PDF Reports
                        </div>
                        <div className="feature-check">
                            <CheckIcon />
                            1-minute monitoring intervals
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
};
