import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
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
    const [recentIncidents, setRecentIncidents] = useState([]);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        const fetchData = async () => {
            try {
                const [statsRes, incidentsRes] = await Promise.all([
                    api.stats.getOverview(),
                    api.incidents.list({ limit: 5 })
                ]);
                setStats(statsRes.stats);
                setRecentIncidents(incidentsRes.incidents || []);
            } catch (err) {
                console.error('Failed to load dashboard', err);
            } finally {
                setLoading(false);
            }
        };
        fetchData();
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
                <div className="lg-col-span-2 glass-panel animate-slide-up stagger-4 p-6">
                    <h3 className="font-semibold mb-4">Incident Activity (last 14 days)</h3>
                    {stats?.activityByDay?.length > 0 ? (
                        <div className="flex items-end gap-1" style={{ height: '280px' }}>
                            {stats.activityByDay.map(({ date, count }) => {
                                const max = Math.max(1, ...stats.activityByDay.map(d => d.count));
                                const pct = max ? (count / max) * 100 : 0;
                                return (
                                    <div key={date} className="flex-1 flex flex-col items-center gap-1">
                                        <div
                                            className="w-full rounded-t min-h-[4px] transition-all"
                                            style={{
                                                height: `${Math.max(pct, 4)}%`,
                                                background: 'var(--accent)',
                                                opacity: count ? 0.9 : 0.2
                                            }}
                                            title={`${date}: ${count} incident(s)`}
                                        />
                                        <span className="text-tertiary text-xs truncate w-full text-center" style={{ fontSize: '0.65rem' }}>
                                            {new Date(date).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
                                        </span>
                                    </div>
                                );
                            })}
                        </div>
                    ) : (
                        <div className="flex items-center justify-center" style={{ height: '280px' }}>
                            <p className="text-secondary text-sm">No incident data in the last 14 days.</p>
                        </div>
                    )}
                </div>
                <div className="glass-panel animate-slide-up stagger-5 p-6 flex flex-col">
                    <h3 className="font-semibold mb-4">Recent Alerts</h3>
                    {recentIncidents.length > 0 ? (
                        <ul className="space-y-3 flex-1 overflow-auto">
                            {recentIncidents.map(inc => (
                                <li key={inc.id} className="border-b border-border pb-3 last:border-0 last:pb-0">
                                    <Link to={`/domains/${inc.domain?.id}`} className="font-medium text-sm block truncate" style={{ color: 'var(--text-primary)', textDecoration: 'none' }}>
                                        {inc.domain?.url}
                                    </Link>
                                    <span className="text-tertiary text-xs">
                                        {inc.type.replace('_', ' ')} · {new Date(inc.created_at).toLocaleString()}
                                    </span>
                                </li>
                            ))}
                        </ul>
                    ) : (
                        <p className="text-secondary text-sm">No recent incidents.</p>
                    )}
                    <Link to="/incidents" className="btn btn-secondary mt-4 w-full text-center" style={{ padding: '0.5rem', fontSize: '0.8125rem', textDecoration: 'none' }}>
                        View all incidents
                    </Link>
                </div>
            </div>
        </div>
    );
};
