import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api } from '../lib/api';
import { useLocale } from '../contexts/LocaleContext';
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
function relativeTime(iso, t) {
  const diff = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return t('common.justNow');
  if (mins < 60) return t('common.minutesAgo', { n: mins });
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return t('common.hoursAgo', { n: hrs });
  const days = Math.floor(hrs / 24);
  return t('common.daysAgo', { n: days });
}

/* Dossier tooltip — portal-less div, Tailwind classes apply */
function ActivityTooltip({ active, payload, label }) {
  const { t, plural } = useLocale();
  if (!active || !payload?.length) return null;
  return (
    <div className="border border-border bg-popover px-3 py-2">
      <p className="font-mono text-[0.6875rem] font-semibold uppercase tracking-(--tracking-header) text-muted-foreground">
        {label}
      </p>
      <p className="font-mono text-sm text-foreground">
        {payload[0].value}{' '}
        {plural(payload[0].value, { one: t('incidents.unit.one'), other: t('incidents.unit.other') })}
      </p>
    </div>
  );
}

export const Dashboard = () => {
  const { t } = useLocale();
  const [stats, setStats] = useState(null);
  const [recentIncidents, setRecentIncidents] = useState([]);
  const [domains, setDomains] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [period, setPeriod] = useState('7d');

  useEffect(() => {
    const fetchData = async () => {
      try {
        const [statsRes, incidentsRes, domainsRes] = await Promise.all([
          api.stats.getOverview(),
          api.incidents.list({ limit: 20 }),
          api.domains.list()
        ]);
        setStats(statsRes.stats);
        setRecentIncidents(incidentsRes.incidents || []);
        setDomains(domainsRes.domains || domainsRes || []);
      } catch (err) {
        console.error('Failed to load dashboard', err);
        setError(t('dashboard.loadFailed'));
      } finally {
        setLoading(false);
      }
    };
    fetchData();
  }, [t]);

  const activity = React.useMemo(() => {
    const series = (stats?.activityByDay || []).map(({ date, count }) => ({
      date: new Date(date).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
      count,
    }));
    const days = period === '30d' ? 30 : 7;
    return series.slice(-days);
  }, [stats, period]);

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
          <AlertDescription>{error}</AlertDescription>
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
                <div className="h-[280px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={activity} margin={{ top: 8, right: 8, bottom: 0, left: -18 }}>
                      <defs>
                        <linearGradient id="goldFill" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="var(--color-chart-1)" stopOpacity={0.25} />
                          <stop offset="100%" stopColor="var(--color-chart-1)" stopOpacity={0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid stroke="var(--color-border)" strokeDasharray="0" vertical={false} />
                      <XAxis
                        dataKey="date"
                        tickLine={false}
                        axisLine={false}
                        tick={{ fontSize: 11, fontFamily: 'JetBrains Mono', fill: 'var(--color-muted-foreground)' }}
                      />
                      <YAxis
                        allowDecimals={false}
                        tickLine={false}
                        axisLine={false}
                        tick={{ fontSize: 11, fontFamily: 'JetBrains Mono', fill: 'var(--color-muted-foreground)' }}
                      />
                      <Tooltip content={<ActivityTooltip />} cursor={{ stroke: 'var(--color-border)' }} />
                      <Area
                        type="monotone"
                        dataKey="count"
                        stroke="var(--color-chart-1)"
                        strokeWidth={2}
                        fill="url(#goldFill)"
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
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
                    <StatusDot status={d.status || 'unknown'} />
                    <span dir="ltr" className="truncate text-start font-mono text-[0.8rem] text-foreground">
                      {d.url}
                    </span>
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
