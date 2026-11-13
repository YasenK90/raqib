import React, { Suspense, lazy, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../lib/api';
import { useQuery } from '@tanstack/react-query';
import { queryClient, qk, currentWs } from '../lib/queryClient';
import { useIncidentStream } from '../lib/useIncidentStream';
import { useLocale } from '../contexts/LocaleContext';
import { formatDate, relativeTime } from '../lib/format';
import { PageHeader } from '@/components/ui/page-header';
import { SectionHeading } from '@/components/ui/section-heading';
import { DossierGrid, DossierCell } from '@/components/ui/dossier-grid';
import { StatCard } from '@/components/ui/stat-card';
import { StatusDot } from '@/components/ui/status-dot';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Skeleton } from '@/components/ui/skeleton';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Reveal } from '@/components/ui/reveal';
import { Kicker } from '@/components/ui/kicker';

const IncidentActivityChart = lazy(() => import('../components/charts/IncidentActivityChart'));

// DOSSIER DASHBOARD (CLAUDE.md v2.2 Phase 4 — BT6 register).
// Logic preserved verbatim from Dashboard.jsx.legacy (useEffect + Promise.all).
// Chart renders activityByDay incident counts — titled "Incident activity",
// never "Uptime" (no aggregate uptime-series endpoint exists; see plan ADR).

function incidentSeverity(type, status) {
  if (status === 'resolved') return 'healthy';
  const map = {
    downtime: 'down',
    defacement: 'down',
    ssl_expiry: 'warning',
    ssl_warning: 'warning',
    vulnerable_stack: 'down',
  };
  return map[type] || 'info';
}

function incidentBadgeVariant(type) {
  const map = {
    downtime: 'down',
    defacement: 'down',
    ssl_expiry: 'warning',
    ssl_warning: 'warning',
  };
  return map[type] || 'info';
}

// Module scope, so t() is passed in rather than hooked. Arabic puts the
// preposition first ("قبل 5 دقيقة"), which a `${n} + suffix` template cannot
// express — hence full interpolated strings per bucket.

export const Dashboard = () => {
  const { t, locale } = useLocale();
  const [period, setPeriod] = useState('7d');

  // The live stream triggers background refreshes (no skeleton flash per
  // event); locale switches re-fetch in the foreground via the deps.
  // t is deliberately NOT a key/dep: the data is not localized and rendered
  // strings recompute on locale change. The key carries the workspace id.
  const ws = currentWs();
  const { data, isPending: loading, error } = useQuery({
    queryKey: qk.dashboard(ws),
    queryFn: async () => {
      const [statsRes, incidentsRes, domainsRes] = await Promise.all([
        api.stats.getOverview(),
        api.incidents.list({ limit: 20 }),
        api.domains.list()
      ]);
      return {
        stats: statsRes.stats,
        recentIncidents: incidentsRes.incidents || [],
        domains: domainsRes.domains || domainsRes || [],
      };
    },
  });
  // Stream events invalidate; the active query refetches in the background.
  const fetchData = () => queryClient.invalidateQueries({ queryKey: qk.dashboard(ws) });
  const stats = data?.stats || null;
  const recentIncidents = data?.recentIncidents || [];
  const domains = data?.domains || [];

  // Live incident updates: refresh stats + map when the worker reports anything.
  useIncidentStream({ onEvent: () => fetchData() });

  const activity = React.useMemo(() => {
    const series = (stats?.activityByDay || []).map(({ date, count }) => ({
      date: formatDate(date, locale, { withYear: false }),
      count,
    }));
    const days = period === '30d' ? 30 : 7;
    return series.slice(-days);
  }, [stats, period, locale]);

  return (
    <div className="space-y-6">
      <PageHeader
        kicker={t('dashboard.kicker')}
        title={t('dashboard.title')}
        sub={
          stats
            ? t('dashboard.summary', {
                domains: stats.activeDomains,
                down: stats.statusCounts?.down || 0,
                ssl: stats.sslWarnings || 0,
              })
            : t('dashboard.summaryFallback')
        }
      />

      {error && (
        <Alert variant="destructive">
          <AlertTitle>{t('common.fetchFailed')}</AlertTitle>
          <AlertDescription>{t('dashboard.loadFailed')}</AlertDescription>
        </Alert>
      )}

      {/* ── First-run onboarding ──
          Signup lands here, and with no domains every section below is an empty
          shell — the only call to action used to be the fleet-map placeholder at
          the very bottom of the page, three empty sections down. This puts the
          first step directly under the page title and links straight to the open
          add-domain form rather than to the Domains page. */}
      {!loading && !error && domains.length === 0 && (
        <Card className="border-s-2 border-s-primary">
          <CardContent className="flex flex-col gap-4 py-6 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-2">
              <Kicker>{t('dashboard.onboarding.kicker')}</Kicker>
              <h2 className="font-display text-2xl font-medium text-foreground">
                {t('dashboard.onboarding.title')}
              </h2>
              <p className="max-w-xl text-sm leading-relaxed text-muted-foreground">
                {t('dashboard.onboarding.body')}
              </p>
            </div>
            <Link to="/domains?add=1" className="shrink-0 no-underline">
              <Button variant="magnetic">{t('domains.addFirst')}</Button>
            </Link>
          </CardContent>
        </Card>
      )}

      {/* ── Stat strip — 1px-rule DossierGrid ── */}
      <Reveal>
        {loading ? (
          <DossierGrid>
            {Array.from({ length: 4 }).map((_, i) => (
              <DossierCell key={i}>
                <Skeleton className="h-4 w-24" />
                <Skeleton className="mt-3 h-8 w-16" />
              </DossierCell>
            ))}
          </DossierGrid>
        ) : stats ? (
          <DossierGrid>
            <DossierCell to="/domains">
              <StatCard
                label={t('dashboard.stat.domainsMonitored')}
                value={stats.activeDomains}
                trend={stats.totalDomains - stats.activeDomains > 0 ? 'neutral' : 'up'}
                trendValue={t('dashboard.trend.inactive', { n: stats.totalDomains - stats.activeDomains })}
              />
            </DossierCell>
            <DossierCell to="/incidents">
              <StatCard
                label={t('dashboard.stat.globalUptime')}
                value={`${stats.uptimePercent}%`}
                trend={stats.statusCounts.down > 0 ? 'down' : 'up'}
                trendValue={t('dashboard.trend.down', { n: stats.statusCounts.down || 0 })}
              />
            </DossierCell>
            <DossierCell to="/incidents">
              <StatCard
                label={t('dashboard.stat.defacements')}
                value={stats.statusCounts.defaced || 0}
                trend={stats.statusCounts.defaced > 0 ? 'down' : 'up'}
                trendValue={t('dashboard.trend.historical', { n: stats.incidentBreakdown.defacement || 0 })}
              />
            </DossierCell>
            <DossierCell to="/domains">
              <StatCard
                label={t('dashboard.stat.sslWarnings')}
                value={stats.sslWarnings}
                trend={stats.sslWarnings > 0 ? 'neutral' : 'up'}
                trendValue={t('dashboard.trend.expiringSoon')}
              />
            </DossierCell>
          </DossierGrid>
        ) : null}
      </Reveal>

      {/* ── Chart + Signal feed ── */}
      <Reveal delay={100}>
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          {/* Incident activity — 2/3 */}
          <Card className="lg:col-span-2">
            <CardHeader className="flex flex-row items-start justify-between space-y-0">
              <SectionHeading
                kicker={t('dashboard.kicker.telemetry')}
                title={t('dashboard.incidentActivity')}
                className="space-y-2 [&_h1]:text-2xl [&_h1]:md:text-3xl"
              />
              <ToggleGroup
                type="single"
                value={period}
                onValueChange={(v) => v && setPeriod(v)}
                aria-label={t('dashboard.chartPeriod')}
              >
                <ToggleGroupItem value="7d">{t('dashboard.period7d')}</ToggleGroupItem>
                <ToggleGroupItem value="30d">{t('dashboard.period30d')}</ToggleGroupItem>
              </ToggleGroup>
            </CardHeader>
            <CardContent>
              {loading ? (
                <Skeleton className="h-[280px] w-full" />
              ) : activity.length > 0 ? (
                <Suspense fallback={<Skeleton className="h-[280px] w-full" />}>
                  <IncidentActivityChart data={activity} />
                </Suspense>
              ) : (
                <div className="flex h-[280px] items-center justify-center">
                  <p className="font-mono text-[0.6875rem] uppercase tracking-(--tracking-header) text-muted-foreground">
                    {t('dashboard.noIncidentData')}
                  </p>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Signal feed — 1/3 */}
          <Card className="relative flex flex-col">
            <span
              aria-hidden="true"
              className="absolute right-4 top-6 hidden font-mono text-[0.6875rem] font-semibold uppercase tracking-(--tracking-header) text-primary/60 [writing-mode:vertical-lr] rotate-180 xl:block"
            >
              {t('dashboard.liveFeed')}
            </span>
            <CardHeader>
              <SectionHeading
                kicker={t('dashboard.kicker.feed')}
                title={t('dashboard.recentAlerts')}
                className="space-y-2 [&_h1]:text-2xl [&_h1]:md:text-3xl"
              />
            </CardHeader>
            <CardContent className="flex-1">
              {loading ? (
                <div className="space-y-4">
                  {Array.from({ length: 5 }).map((_, i) => (
                    <Skeleton key={i} className="h-12 w-full" />
                  ))}
                </div>
              ) : recentIncidents.length > 0 ? (
                <ScrollArea className="h-[280px] pe-3">
                  <ul className="space-y-4">
                    {recentIncidents.map((inc) => (
                      <li key={inc.id} className="flex items-start gap-3 border-b border-border pb-3 last:border-0">
                        <StatusDot
                          status={incidentSeverity(inc.type, inc.status)}
                          className="mt-1.5"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="mb-1 flex items-center gap-2">
                            <Badge variant={incidentBadgeVariant(inc.type)}>
                              {inc.type.replace('_', ' ')}
                            </Badge>
                            <span className="font-mono text-[0.6875rem] text-muted-foreground">
                              {relativeTime(inc.created_at, t)}
                            </span>
                          </div>
                          <Link
                            to={`/domains/${inc.domain?.id}`}
                            dir="ltr"
                            className="block truncate text-start text-sm text-status-info no-underline hover:text-foreground"
                          >
                            {inc.domain?.url}
                          </Link>
                        </div>
                      </li>
                    ))}
                  </ul>
                </ScrollArea>
              ) : (
                <p className="flex h-[280px] items-center justify-center font-mono text-[0.6875rem] uppercase tracking-(--tracking-header) text-muted-foreground">
                  {t('dashboard.noRecentIncidents')}
                </p>
              )}
              <Link to="/incidents" className="mt-4 block no-underline">
                <Button variant="outline" className="w-full">
                  {t('dashboard.viewAllIncidents')}
                </Button>
              </Link>
            </CardContent>
          </Card>
        </div>
      </Reveal>

      {/* ── Fleet status — domain map ── */}
      <Reveal delay={200}>
        <div className="space-y-4">
          <SectionHeading kicker={t('dashboard.kicker.fleet')} title={t('dashboard.domainStatusMap')} className="space-y-2 [&_h1]:text-2xl [&_h1]:md:text-3xl" />
          {loading ? (
            <DossierGrid cols="grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
              {Array.from({ length: 10 }).map((_, i) => (
                <DossierCell key={i}>
                  <Skeleton className="h-4 w-3/4" />
                  <Skeleton className="mt-2 h-3 w-1/2" />
                </DossierCell>
              ))}
            </DossierGrid>
          ) : domains.length > 0 ? (
            <DossierGrid cols="grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
              {domains.map((d) => (
                <DossierCell key={d.id} to={`/domains/${d.id}`} className="space-y-2 p-4">
                  <div className="flex items-center gap-2">
                    <StatusDot status={d.last_status || 'unknown'} />
                    <span dir="ltr" className="truncate text-start font-mono text-[0.8rem] text-foreground">
                      {d.url}
                    </span>
                    {d.integrity && (
                      <span
                        className="ms-auto font-mono text-[0.6875rem] font-semibold"
                        title={t('status.integrity.title')}
                        style={{ color: d.integrity.score >= 80 ? 'var(--status-healthy)' : d.integrity.score >= 50 ? 'var(--status-warning)' : 'var(--status-down)' }}
                      >
                        {d.integrity.score}
                      </span>
                    )}
                  </div>
                  <p className="font-mono text-[0.6875rem] text-muted-foreground">
                    {d.last_checked_at
                      ? t('dashboard.checkedAgo', { when: relativeTime(d.last_checked_at, t) })
                      : t('dashboard.neverChecked')}
                  </p>
                </DossierCell>
              ))}
            </DossierGrid>
          ) : (
            <div className="border border-border bg-card p-8 text-center">
              <p className="font-mono text-[0.6875rem] uppercase tracking-(--tracking-header) text-muted-foreground">
                {t('dashboard.noDomainsEnrolled')}
              </p>
              <Link to="/domains?add=1" className="mt-4 inline-block no-underline">
                <Button>{t('domains.addFirst')}</Button>
              </Link>
            </div>
          )}
        </div>
      </Reveal>
    </div>
  );
};
