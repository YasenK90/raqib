import React, { useEffect, useState } from 'react';
import { useAuth } from '../../contexts/AuthContext';
import { api } from '../../lib/api';

const StatCard = ({ title, value, subtitle, icon, accentColor, iconColor }) => (
    <div className={`stat-card animate-slide-up ${accentColor}`}>
        <div className="flex justify-between items-start mb-4">
            <div>
                <p className="text-sm text-secondary mb-1">{title}</p>
                <div className="stat-value">{value}</div>
            </div>
            <div className={`stat-icon ${iconColor}`}>
                <svg style={{ width: '18px', height: '18px' }} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d={icon} />
                </svg>
            </div>
        </div>
        {subtitle && <p className="text-xs text-tertiary">{subtitle}</p>}
    </div>
);

export const AdminDashboard = () => {
    const { isAdmin } = useAuth();
    const [stats, setStats] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');

    useEffect(() => {
        const fetchStats = async () => {
            try {
                const data = await api.admin.stats();
                setStats(data.stats);
            } catch (err) {
                setError(err.message || 'Failed to load admin stats');
            } finally {
                setLoading(false);
            }
        };
        fetchStats();
    }, []);

    if (!isAdmin) {
        return (
            <div className="glass-panel text-center p-8">
                <p className="text-danger font-bold">Access Denied</p>
                <p className="text-secondary mt-2">You do not have admin privileges.</p>
            </div>
        );
    }

    return (
        <div className="space-y-6">
            <div className="page-header animate-fade-in">
                <div className="flex items-center gap-3">
                    <h1>Admin Overview</h1>
                    <span className="badge badge-accent" style={{ fontSize: '0.625rem', padding: '0.15rem 0.5rem' }}>ADMIN</span>
                </div>
                <p>Platform-wide statistics and health overview.</p>
            </div>

            {error && <div className="alert alert-danger">{error}</div>}

            {loading ? (
                <div className="grid grid-cols-1 md-grid-cols-2 lg-grid-cols-4 gap-4">
                    {[...Array(6)].map((_, i) => (
                        <div key={i} className="stat-card">
                            <div className="skeleton skeleton-title" style={{ width: '40%' }}></div>
                            <div className="skeleton" style={{ height: '2rem', width: '50%', marginBottom: '0.75rem' }}></div>
                            <div className="skeleton skeleton-text" style={{ width: '60%' }}></div>
                        </div>
                    ))}
                </div>
            ) : stats && (
                <>
                    <div className="grid grid-cols-1 md-grid-cols-2 lg-grid-cols-3 gap-4">
                        <StatCard
                            title="Total Agencies"
                            value={stats.totalAgencies}
                            subtitle={`${stats.activeSubscriptions} active, ${stats.trialingAgencies} trialing`}
                            icon="M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4"
                            accentColor="accent-purple"
                            iconColor="purple"
                        />
                        <StatCard
                            title="Total Domains"
                            value={stats.totalDomains}
                            subtitle={`${stats.activeDomains} actively monitored`}
                            icon="M21 12a9 9 0 01-9 9m9-9a9 9 0 00-9-9m9 9H3m9 9a9 9 0 01-9-9m9 9c1.657 0 3-4.03 3-9s-1.343-9-3-9m0 18c-1.657 0-3-4.03-3-9s1.343-9 3-9m-9 9a9 9 0 019-9"
                            accentColor="accent-cyan"
                            iconColor="cyan"
                        />
                        <StatCard
                            title="Total Incidents"
                            value={stats.totalIncidents}
                            subtitle={`${stats.recentIncidents} in last 24 hours`}
                            icon="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"
                            accentColor="accent-red"
                            iconColor="red"
                        />
                    </div>

                    {/* Breakdown Panels */}
                    <div className="grid grid-cols-1 md-grid-cols-2 gap-6">
                        <div className="glass-panel animate-slide-up stagger-4">
                            <h2 className="mb-4">Domain Status Distribution</h2>
                            <div className="space-y-3">
                                {Object.entries(stats.statusCounts).map(([status, count]) => (
                                    <div key={status} className="flex justify-between items-center p-3" style={{ background: 'var(--surface-1)', borderRadius: 'var(--radius-md)' }}>
                                        <div className="flex items-center gap-2">
                                            <span className={`status-dot status-${status}`} />
                                            <span className="capitalize font-medium text-sm">{status.replace('_', ' ')}</span>
                                        </div>
                                        <span className="font-bold">{count}</span>
                                    </div>
                                ))}
                                {Object.keys(stats.statusCounts).length === 0 && (
                                    <p className="text-sm text-secondary">No domain data yet.</p>
                                )}
                            </div>
                        </div>

                        <div className="glass-panel animate-slide-up stagger-5">
                            <h2 className="mb-4">Plan Tier Breakdown</h2>
                            <div className="space-y-3">
                                {Object.entries(stats.planBreakdown).map(([plan, count]) => (
                                    <div key={plan} className="flex justify-between items-center p-3" style={{ background: 'var(--surface-1)', borderRadius: 'var(--radius-md)' }}>
                                        <span className="capitalize font-medium text-sm">{plan}</span>
                                        <span className="font-bold">{count}</span>
                                    </div>
                                ))}
                                {Object.keys(stats.planBreakdown).length === 0 && (
                                    <p className="text-sm text-secondary">No agency data yet.</p>
                                )}
                            </div>
                        </div>
                    </div>
                </>
            )}
        </div>
    );
};
