import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../lib/api';
import { Card, CardHeader, CardBody } from '../components/ui/Card';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';

/* ── Icons ── */
const GlobeIcon = () => (
  <svg className="w-[18px] h-[18px]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M21 12a9 9 0 01-9 9m9-9a9 9 0 00-9-9m9 9H3m9 9a9 9 0 01-9-9m9 9c1.657 0 3-4.03 3-9s-1.343-9-3-9m0 18c-1.657 0-3-4.03-3-9s1.343-9 3-9m-9 9a9 9 0 019-9" />
  </svg>
);

const TrendUpIcon = () => (
  <svg className="w-[18px] h-[18px]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M13 7h8m0 0v8m0-8l-8 8-4-4-6 6" />
  </svg>
);

const AlertTriangleIcon = () => (
  <svg className="w-[18px] h-[18px]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
  </svg>
);

const LockIcon = () => (
  <svg className="w-[18px] h-[18px]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
  </svg>
);

/* ── Stat Card ── */
const StatCard = ({ title, value, subtitle, icon, accentColor, iconBg }) => (
  <Card hover className="relative overflow-hidden">
    {/* Left accent bar */}
    <div className={`absolute left-0 top-0 bottom-0 w-[3px] rounded-l-[var(--radius-lg)] ${accentColor}`} />
    <CardBody>
      <div className="flex justify-between items-start mb-4">
        <div>
          <p className="text-[0.8125rem] text-text-secondary mb-1">{title}</p>
          <div className="text-[1.75rem] font-bold tracking-tight leading-none text-text-primary font-display">
            {value}
          </div>
        </div>
        <div className={`w-9 h-9 rounded-[var(--radius-sm)] flex items-center justify-center ${iconBg}`}>
          {icon}
        </div>
      </div>
      {subtitle && <p className="text-xs text-text-tertiary">{subtitle}</p>}
    </CardBody>
  </Card>
);

/* ── Skeleton Card ── */
const SkeletonCard = () => (
  <Card>
    <CardBody>
      <div className="h-6 w-2/5 rounded-[var(--radius-sm)] bg-gradient-to-r from-surface-1 via-surface-2 to-surface-1 bg-[length:200%_100%] animate-[shimmer_1.5s_ease-in-out_infinite]" />
      <div className="h-8 w-1/2 rounded-[var(--radius-sm)] bg-gradient-to-r from-surface-1 via-surface-2 to-surface-1 bg-[length:200%_100%] animate-[shimmer_1.5s_ease-in-out_infinite] mb-3" />
      <div className="h-3.5 w-3/5 rounded-[var(--radius-sm)] bg-gradient-to-r from-surface-1 via-surface-2 to-surface-1 bg-[length:200%_100%] animate-[shimmer_1.5s_ease-in-out_infinite]" />
    </CardBody>
  </Card>
);

/* ── Incident type badge variant ── */
function incidentVariant(type) {
  const map = {
    downtime: 'danger',
    defacement: 'danger',
    ssl_expiry: 'warning',
    ssl_warning: 'warning',
  };
  return map[type] || 'neutral';
}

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
    <div className="space-y-6 animate-fade-in">
      {/* ── Page header ── */}
      <div>
        <h1 className="font-display text-[1.75rem] font-bold tracking-tight">Dashboard Overview</h1>
        <p className="text-text-secondary text-sm mt-1">Welcome back! Here's the status of your monitored domains.</p>
      </div>

      {/* ── Stat cards ── */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          <SkeletonCard />
          <SkeletonCard />
          <SkeletonCard />
          <SkeletonCard />
        </div>
      ) : stats ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          <StatCard
            title="Total Monitored"
            value={stats.activeDomains}
            subtitle={`${stats.totalDomains - stats.activeDomains} inactive domains`}
            icon={<GlobeIcon />}
            accentColor="bg-brand-500"
            iconBg="bg-brand-500/15 text-brand-400"
          />
          <StatCard
            title="Global Uptime"
            value={`${stats.uptimePercent}%`}
            subtitle={`${stats.statusCounts.down || 0} currently down`}
            icon={<TrendUpIcon />}
            accentColor="bg-success"
            iconBg="bg-success-muted text-success"
          />
          <StatCard
            title="Defacements"
            value={stats.statusCounts.defaced || 0}
            subtitle={`${stats.incidentBreakdown.defacement || 0} historically`}
            icon={<AlertTriangleIcon />}
            accentColor="bg-danger"
            iconBg="bg-danger-muted text-danger"
          />
          <StatCard
            title="SSL Warnings"
            value={stats.sslWarnings}
            subtitle="Certificates expiring soon"
            icon={<LockIcon />}
            accentColor="bg-warning"
            iconBg="bg-warning-muted text-warning"
          />
        </div>
      ) : (
        <Card>
          <CardBody className="text-center py-8">
            <p className="text-text-secondary">Unable to load dashboard stats.</p>
          </CardBody>
        </Card>
      )}

      {/* ── Activity chart + Recent alerts ── */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Incident Activity Chart — 2/3 */}
        <div className="lg:col-span-2">
          <Card className="animate-slide-up stagger-4">
            <CardHeader>
              <h3 className="font-display text-base font-semibold">Incident Activity (last 14 days)</h3>
            </CardHeader>
            <CardBody>
              {stats?.activityByDay?.length > 0 ? (
                <div className="flex items-end gap-1" style={{ height: '280px' }}>
                  {stats.activityByDay.map(({ date, count }) => {
                    const max = Math.max(1, ...stats.activityByDay.map(d => d.count));
                    const pct = max ? (count / max) * 100 : 0;
                    return (
                      <div key={date} className="flex-1 flex flex-col items-center gap-1">
                        <div
                          className="w-full rounded-t-[var(--radius-xs)] min-h-[4px] transition-all duration-[var(--duration-normal)]"
                          style={{
                            height: `${Math.max(pct, 4)}%`,
                            background: count
                              ? 'linear-gradient(to top, var(--color-brand-700), var(--color-brand-400))'
                              : 'var(--color-surface-3)',
                            opacity: count ? 0.9 : 0.3,
                          }}
                          title={`${date}: ${count} incident(s)`}
                        />
                        <span className="text-text-tertiary text-[0.65rem] truncate w-full text-center">
                          {new Date(date).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
                        </span>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="flex items-center justify-center" style={{ height: '280px' }}>
                  <p className="text-text-secondary text-sm">No incident data in the last 14 days.</p>
                </div>
              )}
            </CardBody>
          </Card>
        </div>

        {/* Recent Alerts — 1/3 */}
        <Card className="animate-slide-up stagger-5 flex flex-col">
          <CardHeader>
            <h3 className="font-display text-base font-semibold">Recent Alerts</h3>
          </CardHeader>
          <CardBody className="flex-1 flex flex-col">
            {recentIncidents.length > 0 ? (
              <ul className="space-y-3 flex-1 overflow-auto">
                {recentIncidents.map(inc => (
                  <li key={inc.id} className="border-b border-border-default pb-3 last:border-0 last:pb-0">
                    <div className="flex items-center gap-2 mb-1">
                      <Badge variant={incidentVariant(inc.type)} dot>
                        {inc.type.replace('_', ' ')}
                      </Badge>
                    </div>
                    <Link
                      to={`/domains/${inc.domain?.id}`}
                      className="font-medium text-[0.8125rem] block truncate text-text-primary hover:text-brand-400 transition-colors no-underline"
                    >
                      {inc.domain?.url}
                    </Link>
                    <span className="text-text-tertiary text-xs">
                      {new Date(inc.created_at).toLocaleString()}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-text-secondary text-sm flex-1 flex items-center justify-center">No recent incidents.</p>
            )}
            <Link to="/incidents" className="no-underline mt-4 block">
              <Button variant="secondary" size="md" className="w-full">
                View all incidents
              </Button>
            </Link>
          </CardBody>
        </Card>
      </div>
    </div>
  );
};
