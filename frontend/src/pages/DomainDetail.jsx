import React, { Suspense, lazy, useEffect, useState, useRef } from 'react';
import { useParams, Link } from 'react-router-dom';
import {
  Camera,
  ChevronLeft,
  ExternalLink,
  RefreshCw,
  Shield,
  Lock,
} from 'lucide-react';
import { api } from '../lib/api';
import { useQuery } from '@tanstack/react-query';
import { queryClient, qk, currentWs } from '../lib/queryClient';
import { incidentSummary, detectedBy } from '../lib/incidentSummary';
import { SignalList } from '../components/incidents/SignalList';
import { BaselineChangeEvidence } from '../components/incidents/BaselineChangeEvidence';
import { VulnerableStackEvidence } from '../components/incidents/VulnerableStackEvidence';
import { IncidentEvidence } from '../components/incidents/IncidentEvidence';
import { IncidentTimeline } from '../components/incidents/IncidentTimeline';
import { useLocale } from '../contexts/LocaleContext';
import { formatDate, formatDateTime } from '../lib/format';
import { useAuth } from '../contexts/AuthContext';
import { cn } from '@/lib/utils';
import { PageHeader } from '@/components/ui/page-header';
import { DomainAlertPreferences } from '@/components/domains/DomainAlertPreferences';
import { SectionHeading } from '@/components/ui/section-heading';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { StatusDot } from '@/components/ui/status-dot';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { DossierRow } from '@/components/ui/dossier-grid';
import { IntegrityDial } from '@/components/integrity/IntegrityDial';
import { useIncidentStream } from '../lib/useIncidentStream';
import { toast } from 'sonner';

const UptimeChart = lazy(() => import('../components/charts/UptimeChart'));
const ResponseTimeChart = lazy(() => import('../components/charts/ResponseTimeChart'));

// DOSSIER REGISTER (CLAUDE.md v2.2 Phase 5). Logic preserved verbatim from
// DomainDetail.jsx.legacy (api.domains.get/check, api.baselines.get/reset,
// api.domains.uptime).

function severityBadge(severity) {
  const map = { critical: 'down', high: 'down', medium: 'warning', low: 'info' };
  return map[severity] || 'pending';
}

function severityStatus(severity) {
  const map = { critical: 'down', high: 'down', medium: 'warning', low: 'info' };
  return map[severity] || 'info';
}

// Catalog keys resolved by the caller with t() — the map previously baked
// English in (the hardcoded-strings finding).
const TYPE_LABEL_KEY = {
  downtime: 'incidents.type.downtime',
  defacement: 'incidents.type.defacement',
  ssl_expiry: 'incidents.type.sslExpiry',
  ssl_warning: 'incidents.type.sslWarning',
  dns_change: 'incidents.type.dnsChange',
  domain_expiry: 'incidents.type.domainExpiry',
  whois_change: 'incidents.type.whoisChange',
  heartbeat_missed: 'incidents.type.heartbeatMissed',
  vulnerable_stack: 'incidents.type.vulnerableStack',
};

const INCIDENT_STATE_KEY = {
  open: 'incidents.state.open',
  acknowledged: 'incidents.state.acknowledged',
  resolved: 'incidents.state.resolved',
};

const INCIDENT_RESOLUTION_KEY = {
  recovered: 'incidents.resolution.recovered',
  accepted: 'incidents.resolution.accepted',
  false_positive: 'incidents.resolution.falsePositive',
};

function incidentStateVariant(status) {
  const map = { open: 'down', acknowledged: 'warning', resolved: 'healthy' };
  return map[status] || 'pending';
}

/**
 * The controls that move an incident's state.
 *
 * Acknowledge is available to any member on anything still open. Accept and
 * false-positive appear only on open defacement incidents, because every other
 * type closes itself once its condition clears — and only for owners/admins,
 * since accepting rewrites the baseline the detector compares against.
 *
 * Both defacement actions confirm first, and the confirmation names the
 * consequence rather than asking "are you sure": accepting a genuine defacement
 * is how you blind the detector to it.
 */
function IncidentActions({ incident, onChanged, canResolve }) {
  const { t } = useLocale();
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(null);

  if (incident.status === 'resolved') return null;

  const isOpenDefacement = incident.type === 'defacement';
  const baselineType = { dns_change: 'Dns', whois_change: 'Whois' }[incident.type] || null;
  const showResolve = isOpenDefacement && canResolve;
  const showAcceptBaseline = baselineType && canResolve;

  async function run(action, fn, successKey, failureKey) {
    setBusy(true);
    try {
      await fn();
      toast.success(t(successKey));
      setConfirming(null);
      await onChanged();
    } catch {
      console.error(`Incident ${action} failed`);
      toast.error(t(failureKey));
    } finally {
      setBusy(false);
    }
  }

  if (confirming) {
    const isBaseline = confirming === 'baseline_accepted';
    const isAccept = confirming === 'accepted';
    if (isBaseline) {
      // DNS and WHOIS incidents share one confirm shape: the observed record
      // becomes the reference; the copy names what that means per type.
      const isWhois = incident.type === 'whois_change';
      return (
        <Alert variant="destructive" className="mt-2">
          <AlertTitle>{t(isWhois ? 'incidents.confirmWhois.title' : 'incidents.confirmDns.title')}</AlertTitle>
          <AlertDescription className="space-y-3">
            <p>{t(isWhois ? 'incidents.confirmWhois.body' : 'incidents.confirmDns.body')}</p>
            <div className="flex gap-2">
              <Button
                size="sm"
                disabled={busy}
                onClick={() => run(
                  'resolve',
                  () => api.incidents.resolve(incident.id, 'accepted'),
                  'incidents.resolved',
                  'incidents.resolveFailed'
                )}
              >
                {t('incidents.confirm.confirm')}
              </Button>
              <Button size="sm" variant="outline" disabled={busy} onClick={() => setConfirming(null)}>
                {t('incidents.confirm.cancel')}
              </Button>
            </div>
          </AlertDescription>
        </Alert>
      );
    }
    return (
      <Alert variant={isAccept ? 'destructive' : 'default'} className="mt-2">
        <AlertTitle>
          {t(isAccept ? 'incidents.confirmAccept.title' : 'incidents.confirmFalsePositive.title')}
        </AlertTitle>
        <AlertDescription className="space-y-3">
          <p>{t(isAccept ? 'incidents.confirmAccept.body' : 'incidents.confirmFalsePositive.body')}</p>
          <div className="flex gap-2">
            <Button
              size="sm"
              disabled={busy}
              onClick={() => run(
                'resolve',
                () => api.incidents.resolve(incident.id, confirming),
                'incidents.resolved',
                'incidents.resolveFailed'
              )}
            >
              {t('incidents.confirm.confirm')}
            </Button>
            <Button size="sm" variant="outline" disabled={busy} onClick={() => setConfirming(null)}>
              {t('incidents.confirm.cancel')}
            </Button>
          </div>
        </AlertDescription>
      </Alert>
    );
  }

  return (
    <div className="flex flex-wrap gap-2 pt-1">
      {incident.status === 'open' && (
        <Button
          size="sm"
          variant="outline"
          disabled={busy}
          onClick={() => run(
            'acknowledge',
            () => api.incidents.acknowledge(incident.id),
            'incidents.acknowledged',
            'incidents.acknowledgeFailed'
          )}
        >
          {t('incidents.action.acknowledge')}
        </Button>
      )}
      {showResolve && (
        <>
          <Button size="sm" variant="outline" disabled={busy} onClick={() => setConfirming('accepted')}>
            {t('incidents.action.accept')}
          </Button>
          <Button size="sm" variant="outline" disabled={busy} onClick={() => setConfirming('false_positive')}>
            {t('incidents.action.falsePositive')}
          </Button>
        </>
      )}
      {showAcceptBaseline && (
        <Button size="sm" variant="outline" disabled={busy} onClick={() => setConfirming('baseline_accepted')}>
          {t(baselineType === 'Whois' ? 'incidents.action.acceptWhois' : 'incidents.action.acceptDns')}
        </Button>
      )}
    </div>
  );
}

export const DomainDetail = () => {
  const { id } = useParams();
  const { membership } = useAuth();

  const { t, locale } = useLocale();
  const [checkLoading, setCheckLoading] = useState(false);
  const [checkMessage, setCheckMessage] = useState('');
  const [resetLoading, setResetLoading] = useState(false);
  const [resetError, setResetError] = useState('');

  const userRole = membership?.role || 'member';
  const canResetBaseline = userRole === 'owner' || userRole === 'admin';

  // The manual check refreshes the page 8s later, once the worker has probably
  // finished. The timer must not fire after unmount (navigate away inside the
  // window and it would setState into a detached page), so it lives in a ref
  // cleared on unmount and replaced on re-check.
  const refreshTimerRef = useRef(null);
  useEffect(() => () => clearTimeout(refreshTimerRef.current), []);

  // One fetcher for the page triple. A failed lookup lands as data null —
  // the not-found branch below — matching the old catch's setDomain(null).
  // The key includes the workspace + domain id. SSE events and post-mutation
  // refreshes invalidate this key: TanStack refetches in the background while
  // the current data stays on screen (no full-page skeleton flash, which the
  // hand-rolled foreground refetch used to do on every live event).
  const ws = currentWs();
  const { data, isPending: loading } = useQuery({
    queryKey: qk.domain(ws, id),
    queryFn: async () => {
      const [domainRes, baselineRes, uptimeRes] = await Promise.all([
        api.domains.get(id),
        api.baselines.get(id).catch(() => null),
        api.domains.uptime(id).catch(() => null),
      ]);
      return {
        domain: domainRes.domain,
        baseline: baselineRes?.baseline || null,
        uptimeDays: uptimeRes?.days || [],
        latencyByDay: uptimeRes?.latencyByDay || [],
        phases: uptimeRes?.phases || null,
      };
    },
  });
  const fetchData = () => queryClient.invalidateQueries({ queryKey: qk.domain(ws, id) });
  const setData = (updater) => queryClient.setQueryData(
    qk.domain(ws, id),
    (prev) => (typeof updater === 'function' ? updater(prev) : updater)
  );
  const domain = data?.domain || null;
  const baseline = data?.baseline || null;
  const uptimeDays = data?.uptimeDays || [];
  const latencyByDay = data?.latencyByDay || [];
  const stackCves = (data?.incidents || [])
    .filter(i => i.type === 'vulnerable_stack' && i.status !== 'resolved')
    .map(i => ({
      cveId: i.details?.cve_id || '',
      title: i.details?.title || null,
      cvss: i.details?.cvss ?? null,
      product: i.details?.product || '',
      matchedVersion: i.details?.matched_version ?? null,
      kev: i.details?.kev ?? false,
    }));
  const phases = data?.phases || null;

  // Live updates: an incident event for this domain triggers a refresh —
  // polling stays as the fallback, the stream only makes updates sooner.
  useIncidentStream({ domainId: id, onEvent: () => fetchData() });

  const handleCheck = async () => {
    setCheckLoading(true);
    setCheckMessage('');
    try {
      const res = await api.domains.check(id);
      setCheckMessage(res.message || 'Check enqueued.');
      toast.success(t('domains.checkEnqueued'), { description: res.message || t('domains.manualCheckQueued') });
      clearTimeout(refreshTimerRef.current);
      refreshTimerRef.current = setTimeout(() => {
        fetchData();
        setCheckMessage('');
      }, 8000);
    } catch (err) {
      setCheckMessage(err.message || 'Failed to enqueue check.');
    } finally {
      setCheckLoading(false);
    }
  };

  const handleResetBaseline = async () => {
    setResetLoading(true);
    setResetError('');
    try {
      const res = await api.baselines.reset(id);
      // The reset response's fresh baseline lands in the page data directly.
      setData((d) => ({ ...d, baseline: res.baseline }));
      toast.success(t('domains.baselineReset'), { description: t('domains.baselineResetBody') });
    } catch (err) {
      setResetError(err.message || t('domains.resetBaselineFailed'));
    } finally {
      setResetLoading(false);
    }
  };

  const uptimeSeries = React.useMemo(
    () =>
      uptimeDays.map(({ date, uptime }) => ({
        date: formatDate(date + 'T00:00:00', locale, { withYear: false }),
        uptime,
      })),
    [uptimeDays]
  );

  if (loading) {
    return (
      <div className="mx-auto max-w-6xl space-y-6">
        <Skeleton className="h-6 w-64" />
        <Skeleton className="h-3.5 w-40" />
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <div className="lg:col-span-2">
            <Skeleton className="h-[400px] w-full" />
          </div>
          <div className="space-y-6">
            <Skeleton className="h-[200px] w-full" />
            <Skeleton className="h-[160px] w-full" />
          </div>
        </div>
      </div>
    );
  }

  if (!domain) {
    return (
      <div className="mx-auto max-w-6xl">
        <Card>
          <CardContent className="p-8 text-center">
            <p className="py-4 font-mono text-[0.6875rem] uppercase tracking-(--tracking-header) text-muted-foreground">
              {t('domains.notFound')}
            </p>
            <Link to="/domains">
              <Button variant="secondary" size="sm">{t('domains.backToDomains')}</Button>
            </Link>
          </CardContent>
        </Card>
      </div>
    );
  }

  const sslDaysLeft = domain.ssl_expiry_at
    ? Math.max(0, Math.floor((new Date(domain.ssl_expiry_at) - Date.now()) / (1000 * 60 * 60 * 24)))
    : null;

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      {/* Header */}
      <div className="space-y-4">
        <Link
          to="/domains"
          className="inline-flex items-center gap-1.5 font-mono text-[0.6875rem] uppercase tracking-(--tracking-button) text-status-info no-underline hover:text-foreground"
        >
          <ChevronLeft className="icon-directional h-3.5 w-3.5" aria-hidden="true" />
          {t('domains.backToDomains')}
        </Link>
        <PageHeader
          kicker={t('domains.kickerDetail')}
          title={domain.url}
          titleDir="ltr"
          titleClassName="break-all text-start font-mono text-2xl md:text-3xl"
          sub={domain.group?.name ? t('domains.groupLabel', { name: domain.group.name }) : undefined}
          action={
            <div className="flex items-center gap-2">
              <StatusDot status={domain.last_status || 'unknown'} />
              <Badge variant={domain.is_active ? 'success' : 'pending'}>
                {domain.is_active ? t('domains.active') : t('domains.paused')}
              </Badge>
              <Button onClick={handleCheck} disabled={checkLoading}>
                <RefreshCw aria-hidden="true" className={checkLoading ? 'animate-spin' : ''} />
                {checkLoading ? t('domains.checking') : t('domains.checkNow')}
              </Button>
              <a href={domain.url} target="_blank" rel="noreferrer" className="no-underline">
                <Button variant="secondary">
                  <ExternalLink aria-hidden="true" />
                  {t('domains.visitSite')}
                </Button>
              </a>
            </div>
          }
        />
      </div>

      {checkMessage && (
        <Alert variant="info">
          <AlertTitle>{t('domains.checkQueued')}</AlertTitle>
          <AlertDescription>{checkMessage}</AlertDescription>
        </Alert>
      )}

      {/* Tabs */}
      <Tabs defaultValue="overview">
        <TabsList>
          <TabsTrigger value="overview">{t('domains.overview')}</TabsTrigger>
          <TabsTrigger value="incidents">
            {domain.incidents?.length
              ? t('incidents.withCount', { n: domain.incidents.length })
              : t('nav.incidents')}
          </TabsTrigger>
          <TabsTrigger value="settings">{t('nav.settings')}</TabsTrigger>
        </TabsList>

        {/* ── Overview tab ── */}
        <TabsContent value="overview" className="space-y-6">
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
            {/* Uptime chart — 2/3 */}
            <Card className="lg:col-span-2">
              <CardHeader className="flex flex-row items-center justify-between space-y-0">
                <div className="flex items-center gap-2">
                  <Shield className="h-4 w-4 text-primary" aria-hidden="true" />
                  <CardTitle>{t('domains.uptimeHistory')}</CardTitle>
                </div>
                {uptimeDays.length > 0 && (() => {
                  const avg = uptimeDays.reduce((s, d) => s + d.uptime, 0) / uptimeDays.length;
                  return (
                    <Badge variant={avg >= 99.5 ? 'success' : avg >= 95 ? 'warning' : 'down'}>
                      {t('domains.uptimeAvg', { value: avg.toFixed(2) })}
                    </Badge>
                  );
                })()}
              </CardHeader>
              <CardContent>
                {uptimeSeries.length > 0 ? (
                  <Suspense fallback={<Skeleton className="h-[240px] w-full" />}>
                    <UptimeChart data={uptimeSeries} />
                  </Suspense>
                ) : (
                  <div className="flex h-[240px] items-center justify-center">
                    <p className="font-mono text-[0.6875rem] uppercase tracking-(--tracking-header) text-muted-foreground">
                      {t('domains.noUptimeData')}
                    </p>
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Response time — from the check-outcome series (null days =
                no data, rendered as gaps by the chart's empty guard). */}
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-3">
                  {t('domains.responseTimeTitle')}
                  {(() => {
                    const covered = latencyByDay.filter(d => d.median != null);
                    if (covered.length === 0) return null;
                    const median24h = latencyByDay[latencyByDay.length - 1]?.median;
                    return (
                      <Badge variant="success" className="ms-auto">
                        {median24h != null ? t('domains.responseTimeLast', { value: median24h }) : t('domains.responseTimeAvg', {
                          value: Math.round(covered.reduce((sum, d) => sum + d.median, 0) / covered.length),
                        })}
                      </Badge>
                    );
                  })()}
                </CardTitle>
              </CardHeader>
              <CardContent>
                {phases && (
                  <div className="mb-3 flex flex-wrap gap-x-5 gap-y-1 font-mono text-[0.75rem] text-muted-foreground">
                    {[['http', phases.httpMs], ['ssl', phases.sslMs], ['page', phases.pageMs], ['hash', phases.hashMs]].map(([label, v]) => (
                      <span key={label}>
                        {label}: <span className="text-foreground">{v != null ? `${v} ms` : '—'}</span>
                      </span>
                    ))}
                  </div>
                )}
                {latencyByDay.some(d => d.median != null) ? (
                  <Suspense fallback={<Skeleton className="h-[200px] w-full" />}>
                    <ResponseTimeChart data={latencyByDay} />
                  </Suspense>
                ) : (
                  <div className="flex h-[200px] items-center justify-center">
                    <p className="font-mono text-[0.6875rem] uppercase tracking-(--tracking-header) text-muted-foreground">
                      {t('domains.noResponseData')}
                    </p>
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Status + SSL + baseline — 1/3 */}
            <div className="space-y-6">
              <Card>
                <CardHeader>
                  <div className="flex items-center gap-2">
                    <Shield className="h-4 w-4 text-primary" aria-hidden="true" />
                    <CardTitle>{t('domains.statusOverview')}</CardTitle>
                  </div>
                </CardHeader>
                <CardContent>
                  <dl className="space-y-3.5">
                    {[
                      [t('domains.currentStatus'), (
                        <span className="flex items-center gap-2">
                          <StatusDot status={domain.last_status || 'unknown'} />
                          <span className="font-medium capitalize text-foreground">{domain.last_status || t('domains.statusUnknown')}</span>
                        </span>
                      )],
                      [t('domains.checkInterval'), <span className="font-mono text-foreground">{t('domains.minutesShort', { n: domain.check_interval / 60 })}</span>],
                      [t('domains.lastChecked'), (
                        <span className="font-mono text-foreground">
                          {domain.last_checked_at ? formatDateTime(domain.last_checked_at, locale) : t('domains.never')}
                        </span>
                      )],
                      [t('domains.consecutiveFailures'), (
                        <span className={cn('font-mono font-medium', domain.consecutive_failures > 0 ? 'text-status-down' : 'text-foreground')}>
                          {domain.consecutive_failures}
                        </span>
                      )],
                    ].map(([label, value]) => (
                      <div key={label} className="flex items-center justify-between text-sm">
                        <dt className="font-mono text-[0.6875rem] uppercase tracking-(--tracking-badge) text-muted-foreground">
                          {label}
                        </dt>
                        <dd>{value}</dd>
                      </div>
                    ))}
                  </dl>
                </CardContent>
              </Card>

              {domain.integrity && (
                <Card>
                  <CardHeader>
                    <div className="flex items-center gap-2">
                      <Shield className="h-4 w-4 text-primary" aria-hidden="true" />
                      <CardTitle>{t('status.integrity.title')}</CardTitle>
                    </div>
                  </CardHeader>
                  <CardContent className="flex items-center justify-around">
                    <IntegrityDial score={domain.integrity.score} version={domain.integrity.version} />
                    <div className="space-y-2 text-sm">
                      {Object.entries(domain.integrity.components).map(([name, points]) => (
                        <div key={name} className="flex items-center justify-between gap-6">
                          <span className="font-mono text-[0.6875rem] uppercase tracking-(--tracking-badge) text-muted-foreground">
                            {t(`status.integrity.component.${name}`)}
                          </span>
                          <span className="font-mono text-foreground">{points}</span>
                        </div>
                      ))}
                    </div>
                  </CardContent>
                </Card>
              )}

              <Card>
                <CardHeader>
                  <div className="flex items-center gap-2">
                    <Lock className="h-4 w-4 text-primary" aria-hidden="true" />
                    <CardTitle>{t('domains.sslCertificate')}</CardTitle>
                  </div>
                </CardHeader>
                <CardContent>
                  {domain.ssl_expiry_at ? (
                    <dl className="space-y-3.5">
                      <div className="flex items-center justify-between text-sm">
                        <dt className="font-mono text-[0.6875rem] uppercase tracking-(--tracking-badge) text-muted-foreground">
                          {t('domains.expiresOn')}
                        </dt>
                        <dd className="font-mono text-foreground">
                          {formatDate(domain.ssl_expiry_at, locale)}
                        </dd>
                      </div>
                      <div className="flex items-center justify-between text-sm">
                        <dt className="font-mono text-[0.6875rem] uppercase tracking-(--tracking-badge) text-muted-foreground">
                          {t('domains.daysRemaining')}
                        </dt>
                        <dd>
                          <Badge variant={sslDaysLeft <= 14 ? (sslDaysLeft <= 3 ? 'down' : 'warning') : 'success'}>
                            {sslDaysLeft} days
                          </Badge>
                        </dd>
                      </div>
                    </dl>
                  ) : (
                    <p className="py-2 text-center font-mono text-[0.6875rem] uppercase tracking-(--tracking-header) text-muted-foreground">
                      {t('domains.noSslData')}
                    </p>
                  )}
                </CardContent>
              </Card>

              {/* Stack security — what the fingerprint saw and which known-
                  exploited CVEs match. Non-KEV advisories render in the same
                  list without the KEV badge (visible, never pages). */}
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-3">
                    {t('domains.stackTitle')}
                    {stackCves.length > 0 && (
                      <Badge variant={stackCves.some(c => c.kev) ? 'down' : 'warning'} className="ms-auto">
                        {stackCves.length}
                      </Badge>
                    )}
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-3">
                  {!domain.stack_baseline && (
                    <p className="text-sm text-muted-foreground">{t('domains.stackNoProfile')}</p>
                  )}
                  {domain.stack_baseline && (
                    <div className="font-mono text-[0.8rem] text-muted-foreground" dir="ltr">
                      {[
                        domain.stack_baseline.cms,
                        domain.stack_baseline.cmsVersion,
                        domain.stack_baseline.server,
                        domain.stack_baseline.poweredBy,
                      ].filter(Boolean).join(' · ') || '—'}
                      {domain.stack_baseline.plugins?.length > 0 && (
                        <p className="mt-1">
                          {domain.stack_baseline.plugins.map(p => `${p.slug}${p.version ? ` ${p.version}` : ''}`).join(', ')}
                        </p>
                      )}
                    </div>
                  )}
                  {stackCves.length === 0 && domain.stack_baseline && (
                    <p className="text-sm text-status-healthy">{t('domains.stackClean')}</p>
                  )}
                  {stackCves.map((c) => (
                    <div key={c.cveId} className="border border-border bg-card px-3 py-2">
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <span className="font-mono text-[0.8rem] font-semibold text-foreground" dir="ltr">{c.cveId}</span>
                        {c.kev && <span className="font-mono text-[0.6875rem] uppercase tracking-(--tracking-badge) text-status-down">{t('domains.stackKev')}</span>}
                      </div>
                      <p className="mt-1 text-[0.8rem] text-muted-foreground" dir="ltr">
                        {c.product}{c.matchedVersion ? ` ${c.matchedVersion}` : ''}{c.cvss != null ? ` · CVSS ${c.cvss}` : ''}
                      </p>
                    </div>
                  ))}
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <div className="flex items-center gap-2">
                    <Camera className="h-4 w-4 text-primary" aria-hidden="true" />
                    <CardTitle>{t('domains.baseline')}</CardTitle>
                  </div>
                </CardHeader>
                <CardContent>
                  {baseline?.has_baseline ? (
                    <div className="space-y-4">
                      {baseline.screenshot_url && (
                        <a
                          href={baseline.screenshot_url}
                          target="_blank"
                          rel="noreferrer"
                          className="block overflow-hidden border border-border transition-colors hover:border-muted-foreground/50"
                        >
                          <img
                            src={baseline.screenshot_url}
                            alt={`Baseline screenshot for ${domain.url}`}
                            className="block h-auto w-full"
                          />
                        </a>
                      )}
                      <div className="flex items-center justify-between text-sm">
                        <span className="font-mono text-[0.6875rem] uppercase tracking-(--tracking-badge) text-muted-foreground">
                          {t('domains.hash')}
                        </span>
                        <span dir="ltr" className="max-w-[140px] truncate text-start font-mono text-[0.75rem] text-muted-foreground" title={baseline.hash}>
                          {baseline.hash}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-sm">
                        <span className="font-mono text-[0.6875rem] uppercase tracking-(--tracking-badge) text-muted-foreground">
                          {t('domains.captured')}
                        </span>
                        <span className="font-mono text-foreground">
                          {formatDate(baseline.set_at, locale)}
                        </span>
                      </div>
                      {canResetBaseline ? (
                        <Button
                          variant="outline"
                          size="sm"
                          className="w-full"
                          disabled={resetLoading}
                          onClick={handleResetBaseline}
                        >
                          <RefreshCw aria-hidden="true" />
                          {resetLoading ? t('domains.resetting') : t('domains.resetBaseline')}
                        </Button>
                      ) : (
                        <p className="text-center font-mono text-[0.6875rem] uppercase tracking-(--tracking-button) text-muted-foreground">
                          {t('domains.baselineOwnersOnly')}
                        </p>
                      )}
                      {resetError && (
                        <p role="alert" className="text-center text-sm text-status-down">{resetError}</p>
                      )}
                    </div>
                  ) : (
                    <div className="space-y-3 py-3 text-center">
                      <p className="text-sm text-muted-foreground">
                        No baseline captured yet. One will be set automatically on the next check.
                      </p>
                      {canResetBaseline && (
                        <Button variant="outline" size="sm" disabled={resetLoading} onClick={handleResetBaseline}>
                          <Camera aria-hidden="true" />
                          {resetLoading ? 'Capturing…' : 'Capture now'}
                        </Button>
                      )}
                      {resetError && (
                        <p role="alert" className="text-sm text-status-down">{resetError}</p>
                      )}
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>
          </div>
        </TabsContent>

        {/* ── Incidents tab ── */}
        <TabsContent value="incidents">
          <Card>
            <CardHeader>
              <CardTitle>{t('domains.incidentHistory')}</CardTitle>
            </CardHeader>
            <CardContent>
              {domain.incidents?.length > 0 ? (
                <div className="divide-y divide-border">
                  {domain.incidents.map((incident) => (
                    <DossierRow key={incident.id} className="flex items-start gap-4 py-4">
                      <StatusDot status={severityStatus(incident.severity)} className="mt-2" />
                      <div className="min-w-0 flex-1 space-y-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge variant={severityBadge(incident.severity)}>
                            {t(TYPE_LABEL_KEY[incident.type] || 'incidents.type.' + incident.type)}
                          </Badge>
                          <Badge variant={incidentStateVariant(incident.status)}>
                            {t(INCIDENT_STATE_KEY[incident.status] ?? 'incidents.state.open')}
                          </Badge>
                          <span className="font-mono text-[0.6875rem] text-muted-foreground">
                            {formatDateTime(incident.created_at, locale)}
                          </span>
                          {incident.occurrence_count > 1 && (
                            <span className="font-mono text-[0.6875rem] text-muted-foreground">
                              {t('incidents.occurrences', { count: incident.occurrence_count })}
                            </span>
                          )}
                          {incident.resolution && (
                            <span className="font-mono text-[0.6875rem] uppercase tracking-(--tracking-badge) text-muted-foreground">
                              {t(INCIDENT_RESOLUTION_KEY[incident.resolution] ?? incident.resolution)}
                            </span>
                          )}
                        </div>
                        <p className="text-sm text-muted-foreground">
                          {incidentSummary(incident, t)}
                        </p>

                        {/* Named observations from the content detector, ordered
                            strongest first. This is the payoff of keeping the
                            detector observational: "iframe from a host not seen
                            before" is actionable, "content changed" is not. */}
                        <SignalList
                          signals={incident.details?.signals}
                          detectedBy={detectedBy(incident)}
                          score={incident.details?.signal_score}
                          threshold={incident.details?.signal_threshold}
                          className="pt-1"
                        />

                        {/* Registration-level evidence: nameservers, registrar,
                            expiry — whatever the new detectors recorded. */}
                        <BaselineChangeEvidence incident={incident} />

                        {/* Stack-CVE evidence: the KEV match, its product and
                            the version the fingerprint saw. */}
                        {incident.type === 'vulnerable_stack' && (
                          <VulnerableStackEvidence incident={incident} className="pt-1" />
                        )}

                        <IncidentEvidence
                          incident={incident}
                          baselineUrl={baseline?.screenshot_url}
                        />

                        <IncidentTimeline incident={incident} />

                        <IncidentActions
                          incident={incident}
                          onChanged={fetchData}
                          canResolve={canResetBaseline}
                        />
                      </div>
                    </DossierRow>
                  ))}
                </div>
              ) : (
                <p className="py-6 text-center font-mono text-[0.6875rem] uppercase tracking-(--tracking-header) text-muted-foreground">
                  {t('domains.noIncidentsRecorded')}
                </p>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* ── Settings tab ── */}
        <TabsContent value="settings">
          <Card>
            <CardHeader>
              <CardTitle>{t('domains.settings')}</CardTitle>
            </CardHeader>
            <CardContent>
              <dl className="space-y-3.5">
                <div className="flex items-center justify-between text-sm">
                  <dt className="font-mono text-[0.6875rem] uppercase tracking-(--tracking-badge) text-muted-foreground">
                    {t('domains.checkInterval')}
                  </dt>
                  <dd className="font-mono text-foreground">{t('domains.minutesLong', { n: domain.check_interval / 60 })}</dd>
                </div>
                <div className="flex items-center justify-between text-sm">
                  <dt className="font-mono text-[0.6875rem] uppercase tracking-(--tracking-badge) text-muted-foreground">
                    {t('domains.monitoring')}
                  </dt>
                  <dd>
                    <Badge variant={domain.is_active ? 'success' : 'pending'}>
                      {domain.is_active ? 'Active' : 'Paused'}
                    </Badge>
                  </dd>
                </div>
              </dl>
            </CardContent>
          </Card>

          {/* Per-domain channel/severity overrides — replaces the old
              "configure via API" note this tab used to end with. */}
          <DomainAlertPreferences
            domain={domain}
            onSaved={fetchData}
          />
        </TabsContent>
      </Tabs>
    </div>
  );
};
