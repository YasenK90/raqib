import React, { useEffect, useState } from 'react';
import { useAuth } from '../../contexts/AuthContext';
import { api } from '../../lib/api';
import { Card, CardHeader, CardBody } from '../../components/ui/Card';
import { Badge } from '../../components/ui/Badge';
import { PageHeader } from '../../components/ui/PageHeader';
import { Skeleton } from '../../components/ui/SkeletonLoader';

/* ── Stat Card ── */
const StatCard = ({ title, value, subtitle, delay = 0 }) => (
  <Card className="animate-slide-up" style={{ animationDelay: `${delay}ms` }}>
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

/* ── Status dot color ── */
function statusColor(status) {
  const map = {
    healthy: 'bg-success shadow-[0_0_6px_var(--color-success)]',
    down: 'bg-danger shadow-[0_0_6px_var(--color-danger)]',
    defaced: 'bg-danger shadow-[0_0_6px_var(--color-danger)] animate-pulse',
    ssl_warning: 'bg-warning shadow-[0_0_6px_var(--color-warning)]',
    pending: 'bg-text-tertiary',
  };
  return map[status] || 'bg-text-tertiary';
}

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
      <Card>
        <CardBody className="text-center py-8">
          <p className="text-danger font-bold">Access Denied</p>
          <p className="text-text-secondary mt-2">You do not have admin privileges.</p>
        </CardBody>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      {/* ── Page header ── */}
      <PageHeader
        title="Admin Overview"
        subtitle="Platform-wide statistics and health overview."
      >
        <Badge variant="brand">ADMIN</Badge>
      </PageHeader>

      {error && (
        <div role="alert" className="px-4 py-3 rounded-[var(--radius-sm)] text-[0.8125rem] bg-danger-muted border border-danger/20 text-danger animate-slide-down">
          {error}
        </div>
      )}

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {[...Array(6)].map((_, i) => (
            <Skeleton key={i} className="h-[140px] rounded-[var(--radius-lg)]" />
          ))}
        </div>
      ) : stats && (
        <>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            <StatCard
              title="Total Agencies"
              value={stats.totalAgencies}
              subtitle={`${stats.activeSubscriptions} active, ${stats.trialingAgencies} trialing`}
              delay={0}
            />
            <StatCard
              title="Total Domains"
              value={stats.totalDomains}
              subtitle={`${stats.activeDomains} actively monitored`}
              delay={60}
            />
            <StatCard
              title="Total Incidents"
              value={stats.totalIncidents}
              subtitle={`${stats.recentIncidents} in last 24 hours`}
              delay={120}
            />
          </div>

          {/* Breakdown Panels */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <Card className="animate-slide-up stagger-4">
              <CardHeader>
                <h3 className="font-display text-base font-semibold">Domain Status Distribution</h3>
              </CardHeader>
              <CardBody className="space-y-3">
                {Object.entries(stats.statusCounts).map(([status, count]) => (
                  <div key={status} className="flex justify-between items-center p-3 bg-surface-1 rounded-[var(--radius-md)]">
                    <div className="flex items-center gap-2">
                      <span className={`w-[7px] h-[7px] rounded-full inline-block shrink-0 ${statusColor(status).split(' ')[0]}`} />
                      <span className="capitalize font-medium text-sm">{status.replace('_', ' ')}</span>
                    </div>
                    <span className="font-bold">{count}</span>
                  </div>
                ))}
                {Object.keys(stats.statusCounts).length === 0 && (
                  <p className="text-sm text-text-secondary">No domain data yet.</p>
                )}
              </CardBody>
            </Card>

            <Card className="animate-slide-up stagger-5">
              <CardHeader>
                <h3 className="font-display text-base font-semibold">Plan Tier Breakdown</h3>
              </CardHeader>
              <CardBody className="space-y-3">
                {Object.entries(stats.planBreakdown).map(([plan, count]) => (
                  <div key={plan} className="flex justify-between items-center p-3 bg-surface-1 rounded-[var(--radius-md)]">
                    <span className="capitalize font-medium text-sm">{plan}</span>
                    <span className="font-bold">{count}</span>
                  </div>
                ))}
                {Object.keys(stats.planBreakdown).length === 0 && (
                  <p className="text-sm text-text-secondary">No agency data yet.</p>
                )}
              </CardBody>
            </Card>
          </div>
        </>
      )}
    </div>
  );
};
