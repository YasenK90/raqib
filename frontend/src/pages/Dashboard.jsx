import React, { useEffect, useState } from 'react';
import { api } from '../lib/api';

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

const SkeletonCard = () => (
    <div className="stat-card">
        <div className="skeleton skeleton-title" style={{ width: '40%' }}></div>
        <div className="skeleton" style={{ height: '2rem', width: '50%', marginBottom: '0.75rem' }}></div>
        <div className="skeleton skeleton-text" style={{ width: '60%' }}></div>
    </div>
);

export const Dashboard = () => {
    const [stats, setStats] = useState(null);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        const fetchStats = async () => {
            try {
                const data = await api.stats.getOverview();
                setStats(data.stats);
            } catch (err) {
                console.error('Failed to load stats', err);
            } finally {
                setLoading(false);
            }
        };
        fetchStats();
    }, []);

    return (
        <div className="space-y-6">
            <div className="page-header animate-fade-in">
                <h1>Dashboard Overview</h1>
                <p>Welcome back! Here's the status of your monitored domains.</p>
            </div>

            {loading ? (
                <div className="grid grid-cols-1 md-grid-cols-2 lg-grid-cols-4 gap-4">
                    <SkeletonCard />
                    <SkeletonCard />
                    <SkeletonCard />
                    <SkeletonCard />
                </div>
            ) : stats ? (
                <div className="grid grid-cols-1 md-grid-cols-2 lg-grid-cols-4 gap-4">
                    <StatCard
                        title="Total Monitored"
                        value={stats.activeDomains}
                        subtitle={`${stats.totalDomains - stats.activeDomains} inactive domains`}
                        icon="M21 12a9 9 0 01-9 9m9-9a9 9 0 00-9-9m9 9H3m9 9a9 9 0 01-9-9m9 9c1.657 0 3-4.03 3-9s-1.343-9-3-9m0 18c-1.657 0-3-4.03-3-9s1.343-9 3-9m-9 9a9 9 0 019-9"
                        accentColor="accent-purple"
                        iconColor="purple"
                    />
                    <StatCard
                        title="Global Uptime"
                        value={`${stats.uptimePercent}%`}
                        subtitle={`${stats.statusCounts.down || 0} currently down`}
                        icon="M13 7h8m0 0v8m0-8l-8 8-4-4-6 6"
                        accentColor="accent-green"
                        iconColor="green"
                    />
                    <StatCard
                        title="Defacements"
                        value={stats.statusCounts.defaced || 0}
                        subtitle={`${stats.incidentBreakdown.defacement || 0} historically`}
                        icon="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"
                        accentColor="accent-red"
                        iconColor="red"
                    />
                    <StatCard
                        title="SSL Warnings"
                        value={stats.sslWarnings}
                        subtitle="Certificates expiring soon"
                        icon="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z"
                        accentColor="accent-yellow"
                        iconColor="yellow"
                    />
                </div>
            ) : (
                <div className="glass-panel text-center p-8">
                    <p className="text-secondary">Unable to load dashboard stats.</p>
                </div>
            )}

            <div className="grid grid-cols-1 lg-grid-cols-3 gap-6">
                <div className="lg-col-span-2 glass-panel animate-slide-up stagger-4" style={{ height: '380px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <div className="text-center">
                        <svg style={{ width: '40px', height: '40px', margin: '0 auto 1rem', color: 'var(--text-tertiary)' }} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" d="M7 12l3-3 3 3 4-4M8 21l4-4 4 4M3 4h18M4 4h16v12a1 1 0 01-1 1H5a1 1 0 01-1-1V4z" />
                        </svg>
                        <p className="text-secondary text-sm">Incident Activity Chart</p>
                        <p className="text-tertiary text-xs mt-1">Coming soon</p>
                    </div>
                </div>
                <div className="glass-panel animate-slide-up stagger-5" style={{ height: '380px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <div className="text-center">
                        <svg style={{ width: '40px', height: '40px', margin: '0 auto 1rem', color: 'var(--text-tertiary)' }} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9" />
                        </svg>
                        <p className="text-secondary text-sm">Recent Alerts</p>
                        <p className="text-tertiary text-xs mt-1">Coming soon</p>
                    </div>
                </div>
            </div>
        </div>
    );
};
