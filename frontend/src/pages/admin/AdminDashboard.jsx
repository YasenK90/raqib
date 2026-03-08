import React, { useEffect, useState } from 'react';
import { useAuth } from '../../contexts/AuthContext';
import { api } from '../../lib/api';
import { Card, CardHeader, CardBody } from '../../components/ui/Card';
import { Badge } from '../../components/ui/Badge';

/* ── Icons ── */
const BuildingIcon = () => (
  <svg className="w-[18px] h-[18px]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4" />
  </svg>
);

const GlobeIcon = () => (
  <svg className="w-[18px] h-[18px]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M21 12a9 9 0 01-9 9m9-9a9 9 0 00-9-9m9 9H3m9 9a9 9 0 01-9-9m9 9c1.657 0 3-4.03 3-9s-1.343-9-3-9m0 18c-1.657 0-3-4.03-3-9s1.343-9 3-9m-9 9a9 9 0 019-9" />
  </svg>
);

const AlertTriangleIcon = () => (
  <svg className="w-[18px] h-[18px]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
  </svg>
);

/* ── Stat Card ── */
const StatCard = ({ title, value, subtitle, icon, accentColor, iconBg }) => (
  <Card hover className="relative overflow-hidden">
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
      <div className="h-4 w-2/5 rounded-[var(--radius-sm)] bg-gradient-to-r from-surface-1 via-surface-2 to-surface-1 bg-[length:200%_100%] animate-[shimmer_1.5s_ease-in-out_infinite] mb-3" />
      <div className="h-8 w-1/2 rounded-[var(--radius-sm)] bg-gradient-to-r from-surface-1 via-surface-2 to-surface-1 bg-[length:200%_100%] animate-[shimmer_1.5s_ease-in-out_infinite] mb-3" />
      <div className="h-3.5 w-3/5 rounded-[var(--radius-sm)] bg-gradient-to-r from-surface-1 via-surface-2 to-surface-1 bg-[length:200%_100%] animate-[shimmer_1.5s_ease-in-out_infinite]" />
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
      <div className="animate-fade-in">
        <div className="flex items-center gap-3">
          <h1 className="font-display text-[1.75rem] font-bold tracking-tight">Admin Overview</h1>
          <Badge variant="brand">ADMIN</Badge>
        </div>
        <p className="text-text-secondary text-sm mt-1">Platform-wide statistics and health overview.</p>
      </div>

      {error && (
        <div className="px-4 py-3 rounded-[var(--radius-sm)] text-[0.8125rem] bg-danger-muted border border-danger/20 text-danger animate-slide-down">
          {error}
        </div>
      )}

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {[...Array(6)].map((_, i) => <SkeletonCard key={i} />)}
        </div>
      ) : stats && (
        <>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            <StatCard
              title="Total Agencies"
              value={stats.totalAgencies}
              subtitle={`${stats.activeSubscriptions} active, ${stats.trialingAgencies} trialing`}
              icon={<BuildingIcon />}
              accentColor="bg-brand-500"
              iconBg="bg-brand-500/15 text-brand-400"
            />
            <StatCard
              title="Total Domains"
              value={stats.totalDomains}
              subtitle={`${stats.activeDomains} actively monitored`}
              icon={<GlobeIcon />}
              accentColor="bg-info"
              iconBg="bg-info-muted text-info"
            />
            <StatCard
              title="Total Incidents"
              value={stats.totalIncidents}
              subtitle={`${stats.recentIncidents} in last 24 hours`}
              icon={<AlertTriangleIcon />}
              accentColor="bg-danger"
              iconBg="bg-danger-muted text-danger"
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
                      <span className={`w-[7px] h-[7px] rounded-full inline-block shrink-0 ${statusColor(status)}`} />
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
