import React, { useEffect, useState } from 'react';
import { api } from '../lib/api';

const StatCard = ({ title, value, subtitle, icon, colorClass }) => (
    <div className="glass-card">
        <div className="flex justify-between items-start mb-4">
            <div>
                <p className="text-sm font-medium text-text-muted mb-1">{title}</p>
                <h3 className="text-3xl font-bold">{value}</h3>
            </div>
            <div className={`p-2 rounded-lg ${colorClass}/10 text-${colorClass}`}>
                <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d={icon} />
                </svg>
            </div>
        </div>
        {subtitle && <p className="text-xs text-text-muted">{subtitle}</p>}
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

    if (loading) {
        return <div className="animate-pulse flex h-64 items-center justify-center">Loading overview...</div>;
    }

    return (
        <div className="space-y-6">
            <div>
                <h1 className="text-2xl font-bold mb-1">Dashboard Overview</h1>
                <p className="text-text-muted">Welcome back! Here's the status of your monitored domains.</p>
            </div>

            {stats ? (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                    <StatCard
                        title="Total Monitored"
                        value={stats.activeDomains}
                        subtitle={`${stats.totalDomains - stats.activeDomains} inactive domains`}
                        icon="M21 12a9 9 0 01-9 9m9-9a9 9 0 00-9-9m9 9H3m9 9a9 9 0 01-9-9m9 9c1.657 0 3-4.03 3-9s-1.343-9-3-9m0 18c-1.657 0-3-4.03-3-9s1.343-9 3-9m-9 9a9 9 0 019-9"
                        colorClass="accent-primary"
                    />
                    <StatCard
                        title="Global Uptime"
                        value={`${stats.uptimePercent}%`}
                        subtitle={`${stats.statusCounts.down || 0} currently down`}
                        icon="M13 7h8m0 0v8m0-8l-8 8-4-4-6 6"
                        colorClass="success"
                    />
                    <StatCard
                        title="Defacements"
                        value={stats.statusCounts.defaced || 0}
                        subtitle={`${stats.incidentBreakdown.defacement || 0} historically`}
                        icon="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"
                        colorClass="danger"
                    />
                    <StatCard
                        title="SSL Warnings"
                        value={stats.sslWarnings}
                        subtitle="Certificates expiring soon"
                        icon="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z"
                        colorClass="warning"
                    />
                </div>
            ) : (
                <div className="glass-panel text-center text-text-muted p-8">Unable to load dashboard stats.</div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                <div className="lg:col-span-2 glass-panel h-[400px] flex items-center justify-center">
                    <p className="text-text-muted">Incident Activity Chart (Coming Soon)</p>
                </div>
                <div className="glass-panel h-[400px] flex items-center justify-center">
                    <p className="text-text-muted">Recent Alerts (Coming Soon)</p>
                </div>
            </div>
        </div>
    );
};
