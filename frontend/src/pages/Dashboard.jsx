import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../lib/api';
import { Card, CardHeader, CardBody } from '../components/ui/Card';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { PageHeader } from '../components/ui/PageHeader';
import { SkeletonStats } from '../components/ui/SkeletonLoader';

/* ── Stat Card ── */
const StatCard = ({ title, value, subtitle, delay = 0 }) => (
  <Card className={`animate-slide-up`} style={{ animationDelay: `${delay}ms` }}>
    <CardBody>
      <p className="text-[0.8125rem] text-text-tertiary mb-2">{title}</p>
      <div className="text-[1.75rem] font-bold tracking-tight leading-none text-text-primary font-display animate-count-up"
           style={{ animationDelay: `${delay + 150}ms` }}>
        {value}
      </div>
      {subtitle && <p className="text-xs text-text-tertiary mt-2">{subtitle}</p>}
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
    <div className="space-y-6">
      <PageHeader
        title="Dashboard"
        subtitle={stats ? `${stats.activeDomains} domains monitored · ${stats.statusCounts?.down || 0} down · ${stats.sslWarnings || 0} SSL warnings` : 'Overview'}
      />

      {/* ── Stat cards ── */}
      {loading ? (
        <SkeletonStats count={4} />
      ) : stats ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          <StatCard
            title="Domains monitored"
            value={stats.activeDomains}
            subtitle={`${stats.totalDomains - stats.activeDomains} inactive`}
            delay={0}
          />
          <StatCard
            title="Global uptime"
            value={`${stats.uptimePercent}%`}
            subtitle={`${stats.statusCounts.down || 0} currently down`}
            delay={60}
          />
          <StatCard
            title="Defacements"
            value={stats.statusCounts.defaced || 0}
            subtitle={`${stats.incidentBreakdown.defacement || 0} historically`}
            delay={120}
          />
          <StatCard
            title="SSL warnings"
            value={stats.sslWarnings}
            subtitle="Expiring soon"
            delay={180}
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
                  {stats.activityByDay.map(({ date, count }, i) => {
                    const max = Math.max(1, ...stats.activityByDay.map(d => d.count));
                    const pct = max ? (count / max) * 100 : 0;
                    return (
                      <div key={date} className="flex-1 flex flex-col items-center gap-1">
                        <div
                          className="w-full rounded-t-[var(--radius-xs)] min-h-[4px] bar-animate transition-all duration-[var(--duration-normal)]"
                          style={{
                            height: `${Math.max(pct, 4)}%`,
                            background: count
                              ? 'linear-gradient(to top, var(--color-brand-700), var(--color-brand-400))'
                              : 'var(--color-surface-3)',
                            opacity: count ? 0.9 : 0.3,
                            animationDelay: `${300 + i * 40}ms`,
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
                {recentIncidents.map((inc, i) => (
                  <li key={inc.id}
                      className={`border-b border-border-default pb-3 last:border-0 last:pb-0 animate-slide-in-right`}
                      style={{ animationDelay: `${400 + i * 60}ms` }}>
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
