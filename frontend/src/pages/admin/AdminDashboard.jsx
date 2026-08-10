import React, { useEffect, useState } from 'react';
import { Activity, Building2, Globe, ShieldCheck } from 'lucide-react';
import { api } from '../../lib/api';
import { useLocale } from '../../contexts/LocaleContext';
import { PageHeader } from '@/components/ui/page-header';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { DossierGrid, DossierCell } from '@/components/ui/dossier-grid';
import { StatCard } from '@/components/ui/stat-card';
import { StatusDot } from '@/components/ui/status-dot';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';

// DOSSIER REGISTER (CLAUDE.md v2.2 Phase 7). Logic preserved verbatim from
// AdminDashboard.jsx.legacy (api.admin.stats()).

function statusDotVariant(status) {
  const map = {
    healthy: 'healthy',
    up: 'healthy',
    down: 'down',
    defaced: 'down',
    ssl_warning: 'warning',
    pending: 'pending',
  };
  return map[status] || 'pending';
}

export const AdminDashboard = () => {
  const { t } = useLocale();
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    const fetchStats = async () => {
      try {
        const data = await api.admin.stats();
        setStats(data.stats);
      } catch (err) {
        setError(err.message || t('admin.loadFailed'));
      } finally {
        setLoading(false);
      }
    };
    fetchStats();
  }, [t]);

  return (
    <div className="space-y-6">
      <PageHeader
        kicker={t('admin.kicker')}
        title={t('admin.overview')}
        sub={t('admin.subtitle')}
        action={<Badge variant="default">{t('nav.section.admin')}</Badge>}
      />

      {error && (
        <Alert variant="destructive">
          <AlertTitle>{t('common.fetchFailed')}</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      {loading ? (
        <DossierGrid cols="sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <DossierCell key={i}>
              <Skeleton className="h-4 w-24" />
              <Skeleton className="mt-3 h-8 w-16" />
            </DossierCell>
          ))}
        </DossierGrid>
      ) : stats ? (
        <>
          <DossierGrid cols="sm:grid-cols-2 lg:grid-cols-4">
            <DossierCell>
              <StatCard
                label={t('admin.stat.workspaces')}
                value={stats.totalWorkspaces}
                trend="neutral"
                trendValue={t('admin.trend.subscriptions', { active: stats.activeSubscriptions, trialing: stats.trialingWorkspaces })}
              />
            </DossierCell>
            <DossierCell>
              <StatCard
                label={t('admin.stat.domains')}
                value={stats.totalDomains}
                trend="neutral"
                trendValue={t('admin.trend.monitored', { n: stats.activeDomains })}
              />
            </DossierCell>
            <DossierCell>
              <StatCard
                label={t('admin.stat.incidents')}
                value={stats.totalIncidents}
                trend={stats.recentIncidents > 0 ? 'down' : 'up'}
                trendValue={t('admin.trend.last24h', { n: stats.recentIncidents })}
              />
            </DossierCell>
            <DossierCell>
              <StatCard
                label={t('admin.stat.systemHealth')}
                value={stats.statusCounts?.down > 0 ? t('admin.health.degraded') : t('admin.health.nominal')}
                trend={stats.statusCounts?.down > 0 ? 'down' : 'up'}
                trendValue={t('admin.trend.domainsDown', { n: stats.statusCounts?.down || 0 })}
              />
            </DossierCell>
          </DossierGrid>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            {/* Domain status breakdown */}
            <Card>
              <CardHeader>
                <div className="flex items-center gap-2">
                  <Globe className="h-4 w-4 text-primary" aria-hidden="true" />
                  <CardTitle>{t('admin.domainStatus')}</CardTitle>
                </div>
              </CardHeader>
              <CardContent>
                <div className="space-y-2">
                  {Object.entries(stats.statusCounts || {}).map(([status, count]) => (
                    <div
                      key={status}
                      className="flex items-center justify-between border border-border bg-background px-3 py-2.5"
                    >
                      <span className="flex items-center gap-2">
                        <StatusDot status={statusDotVariant(status)} />
                        <span className="font-mono text-[0.6875rem] uppercase tracking-(--tracking-badge) text-foreground">
                          {status.replace('_', ' ')}
                        </span>
                      </span>
                      <span className="font-mono text-sm font-medium text-foreground">{count}</span>
                    </div>
                  ))}
                  {Object.keys(stats.statusCounts || {}).length === 0 && (
                    <p className="py-3 text-center font-mono text-[0.6875rem] uppercase tracking-(--tracking-header) text-muted-foreground">
                      {t('admin.noDomainsEnrolled')}
                    </p>
                  )}
                </div>
              </CardContent>
            </Card>

            {/* Plan breakdown */}
            <Card>
              <CardHeader>
                <div className="flex items-center gap-2">
                  <Building2 className="h-4 w-4 text-primary" aria-hidden="true" />
                  <CardTitle>{t('admin.planDistribution')}</CardTitle>
                </div>
              </CardHeader>
              <CardContent>
                <div className="space-y-2">
                  {Object.entries(stats.planBreakdown || {}).map(([plan, count]) => (
                    <div
                      key={plan}
                      className="flex items-center justify-between border border-border bg-background px-3 py-2.5"
                    >
                      <span className="flex items-center gap-2">
                        <ShieldCheck className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                        <span className="font-mono text-[0.6875rem] uppercase tracking-(--tracking-badge) text-foreground">
                          {plan}
                        </span>
                      </span>
                      <span className="font-mono text-sm font-medium text-foreground">{count}</span>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          </div>
        </>
      ) : null}
    </div>
  );
};
