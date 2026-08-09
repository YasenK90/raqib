import React, { useEffect, useState, useCallback } from 'react';
import { useParams, Link } from 'react-router-dom';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Camera,
  ChevronLeft,
  ExternalLink,
  RefreshCw,
  Shield,
  Lock,
} from 'lucide-react';
import { api } from '../lib/api';
import { useAuth } from '../contexts/AuthContext';
import { cn } from '@/lib/utils';
import { PageHeader } from '@/components/ui/page-header';
import { SectionHeading } from '@/components/ui/section-heading';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { StatusDot } from '@/components/ui/status-dot';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { DossierRow } from '@/components/ui/dossier-grid';
import { toast } from 'sonner';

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

function typeLabel(type) {
  const map = {
    downtime: 'Downtime',
    defacement: 'Defacement',
    ssl_expiry: 'SSL Expired',
    ssl_warning: 'SSL Warning',
  };
  return map[type] || type.replace(/_/g, ' ');
}

function UptimeTooltip({ active, payload, label }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="border border-border bg-popover px-3 py-2">
      <p className="font-mono text-[0.6875rem] font-semibold uppercase tracking-(--tracking-header) text-muted-foreground">
        {label}
      </p>
      <p className="font-mono text-sm text-foreground">{payload[0].value}% uptime</p>
    </div>
  );
}

export const DomainDetail = () => {
  const { id } = useParams();
  const { membership } = useAuth();

  const [domain, setDomain] = useState(null);
  const [baseline, setBaseline] = useState(null);
  const [uptimeDays, setUptimeDays] = useState([]);
  const [loading, setLoading] = useState(true);
  const [checkLoading, setCheckLoading] = useState(false);
  const [checkMessage, setCheckMessage] = useState('');
  const [resetLoading, setResetLoading] = useState(false);
  const [resetError, setResetError] = useState('');

  const userRole = membership?.role || 'member';
  const canResetBaseline = userRole === 'owner' || userRole === 'admin';

  const fetchData = useCallback(async () => {
    try {
      setLoading(true);
      const [domainRes, baselineRes, uptimeRes] = await Promise.all([
        api.domains.get(id),
        api.baselines.get(id).catch(() => null),
        api.domains.uptime(id).catch(() => null),
      ]);
      setDomain(domainRes.domain);
      if (baselineRes) setBaseline(baselineRes.baseline);
      setUptimeDays(uptimeRes?.days || []);
    } catch {
      setDomain(null);
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => { fetchData(); }, [fetchData]);

  const handleCheck = async () => {
    setCheckLoading(true);
    setCheckMessage('');
    try {
      const res = await api.domains.check(id);
      setCheckMessage(res.message || 'Check enqueued.');
      toast.success('Check enqueued', { description: res.message || 'Manual check queued.' });
      setTimeout(() => {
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
      setBaseline(res.baseline);
      toast.success('Baseline reset', { description: 'New reference captured.' });
    } catch (err) {
      setResetError(err.message || 'Failed to reset baseline.');
    } finally {
      setResetLoading(false);
    }
  };

  const uptimeSeries = React.useMemo(
    () =>
      uptimeDays.map(({ date, uptime }) => ({
        date: new Date(date + 'T00:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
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
              Domain not found
            </p>
            <Link to="/domains">
              <Button variant="secondary" size="sm">Back to domains</Button>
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
          <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
          Back to domains
        </Link>
        <PageHeader
          kicker="Domain"
          title={domain.url}
          titleClassName="break-all font-mono text-2xl md:text-3xl"
          sub={domain.group?.name ? `Group: ${domain.group.name}` : undefined}
          action={
            <div className="flex items-center gap-2">
              <StatusDot status={domain.last_status || 'unknown'} />
              <Badge variant={domain.is_active ? 'success' : 'pending'}>
                {domain.is_active ? 'Active' : 'Paused'}
              </Badge>
              <Button onClick={handleCheck} disabled={checkLoading}>
                <RefreshCw aria-hidden="true" className={checkLoading ? 'animate-spin' : ''} />
                {checkLoading ? 'Checking…' : 'Check now'}
              </Button>
              <a href={domain.url} target="_blank" rel="noreferrer" className="no-underline">
                <Button variant="secondary">
                  <ExternalLink aria-hidden="true" />
                  Visit site
                </Button>
              </a>
            </div>
          }
        />
      </div>

      {checkMessage && (
        <Alert variant="info">
          <AlertTitle>Check queued</AlertTitle>
          <AlertDescription>{checkMessage}</AlertDescription>
        </Alert>
      )}

      {/* Tabs */}
      <Tabs defaultValue="overview">
        <TabsList>
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="incidents">
            Incidents{domain.incidents?.length ? ` (${domain.incidents.length})` : ''}
          </TabsTrigger>
          <TabsTrigger value="settings">Settings</TabsTrigger>
        </TabsList>

        {/* ── Overview tab ── */}
        <TabsContent value="overview" className="space-y-6">
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
            {/* Uptime chart — 2/3 */}
            <Card className="lg:col-span-2">
              <CardHeader className="flex flex-row items-center justify-between space-y-0">
                <div className="flex items-center gap-2">
                  <Shield className="h-4 w-4 text-primary" aria-hidden="true" />
                  <CardTitle>30-day uptime history</CardTitle>
                </div>
                {uptimeDays.length > 0 && (() => {
                  const avg = uptimeDays.reduce((s, d) => s + d.uptime, 0) / uptimeDays.length;
                  return (
                    <Badge variant={avg >= 99.5 ? 'success' : avg >= 95 ? 'warning' : 'down'}>
                      {avg.toFixed(2)}% avg
                    </Badge>
                  );
                })()}
              </CardHeader>
              <CardContent>
                {uptimeSeries.length > 0 ? (
                  <div className="h-[240px] w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={uptimeSeries} margin={{ top: 8, right: 8, bottom: 0, left: -18 }}>
                        <defs>
                          <linearGradient id="uptimeFill" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor="var(--color-chart-1)" stopOpacity={0.25} />
                            <stop offset="100%" stopColor="var(--color-chart-1)" stopOpacity={0} />
                          </linearGradient>
                        </defs>
                        <CartesianGrid stroke="var(--color-border)" vertical={false} />
                        <XAxis
                          dataKey="date"
                          tickLine={false}
                          axisLine={false}
                          interval="preserveStartEnd"
                          tick={{ fontSize: 11, fontFamily: 'JetBrains Mono', fill: 'var(--color-muted-foreground)' }}
                        />
                        <YAxis
                          domain={[90, 100]}
                          tickLine={false}
                          axisLine={false}
                          tick={{ fontSize: 11, fontFamily: 'JetBrains Mono', fill: 'var(--color-muted-foreground)' }}
                        />
                        <Tooltip content={<UptimeTooltip />} cursor={{ stroke: 'var(--color-border)' }} />
                        <Area
                          type="monotone"
                          dataKey="uptime"
                          stroke="var(--color-chart-1)"
                          strokeWidth={2}
                          fill="url(#uptimeFill)"
                        />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                ) : (
                  <div className="flex h-[240px] items-center justify-center">
                    <p className="font-mono text-[0.6875rem] uppercase tracking-(--tracking-header) text-muted-foreground">
                      No uptime data available yet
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
                    <CardTitle>Status overview</CardTitle>
                  </div>
                </CardHeader>
                <CardContent>
                  <dl className="space-y-3.5">
                    {[
                      ['Current status', (
                        <span className="flex items-center gap-2">
                          <StatusDot status={domain.last_status || 'unknown'} />
                          <span className="font-medium capitalize text-foreground">{domain.last_status || 'Unknown'}</span>
                        </span>
                      )],
                      ['Check interval', <span className="font-mono text-foreground">{domain.check_interval / 60} min</span>],
                      ['Last checked', (
                        <span className="font-mono text-foreground">
                          {domain.last_checked_at ? new Date(domain.last_checked_at).toLocaleTimeString() : 'Never'}
                        </span>
                      )],
                      ['Consecutive failures', (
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

              <Card>
                <CardHeader>
                  <div className="flex items-center gap-2">
                    <Lock className="h-4 w-4 text-primary" aria-hidden="true" />
                    <CardTitle>SSL certificate</CardTitle>
                  </div>
                </CardHeader>
                <CardContent>
                  {domain.ssl_expiry_at ? (
                    <dl className="space-y-3.5">
                      <div className="flex items-center justify-between text-sm">
                        <dt className="font-mono text-[0.6875rem] uppercase tracking-(--tracking-badge) text-muted-foreground">
                          Expires on
                        </dt>
                        <dd className="font-mono text-foreground">
                          {new Date(domain.ssl_expiry_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
                        </dd>
                      </div>
                      <div className="flex items-center justify-between text-sm">
                        <dt className="font-mono text-[0.6875rem] uppercase tracking-(--tracking-badge) text-muted-foreground">
                          Days remaining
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
                      No SSL data available yet
                    </p>
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <div className="flex items-center gap-2">
                    <Camera className="h-4 w-4 text-primary" aria-hidden="true" />
                    <CardTitle>Baseline</CardTitle>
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
                          Hash
                        </span>
                        <span className="max-w-[140px] truncate font-mono text-[0.75rem] text-muted-foreground" title={baseline.hash}>
                          {baseline.hash}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-sm">
                        <span className="font-mono text-[0.6875rem] uppercase tracking-(--tracking-badge) text-muted-foreground">
                          Captured
                        </span>
                        <span className="font-mono text-foreground">
                          {new Date(baseline.set_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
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
                          {resetLoading ? 'Resetting…' : 'Reset baseline'}
                        </Button>
                      ) : (
                        <p className="text-center font-mono text-[0.6875rem] uppercase tracking-(--tracking-button) text-muted-foreground">
                          Only owners and admins can reset baselines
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
              <CardTitle>Incident history</CardTitle>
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
                            {typeLabel(incident.type)}
                          </Badge>
                          <span className="font-mono text-[0.6875rem] text-muted-foreground">
                            {new Date(incident.created_at).toLocaleString()}
                          </span>
                        </div>
                        <p className="text-sm text-muted-foreground">
                          {incident.type === 'defacement' && `Visual variance: ${incident.details?.variance?.toFixed(1)}%`}
                          {incident.type === 'downtime' && `Status code: ${incident.details?.status_code || 'Timeout'}`}
                          {incident.type?.includes('ssl') && incident.details?.message}
                        </p>
                        {incident.screenshot_url && (
                          <a
                            href={incident.screenshot_url}
                            target="_blank"
                            rel="noreferrer"
                            className="block max-w-[320px] overflow-hidden border border-border transition-colors hover:border-muted-foreground/50"
                          >
                            <img src={incident.screenshot_url} alt="Incident screenshot" className="block h-auto w-full" />
                          </a>
                        )}
                      </div>
                    </DossierRow>
                  ))}
                </div>
              ) : (
                <p className="py-6 text-center font-mono text-[0.6875rem] uppercase tracking-(--tracking-header) text-muted-foreground">
                  No incidents recorded yet
                </p>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* ── Settings tab ── */}
        <TabsContent value="settings">
          <Card>
            <CardHeader>
              <CardTitle>Domain settings</CardTitle>
            </CardHeader>
            <CardContent>
              <dl className="space-y-3.5">
                <div className="flex items-center justify-between text-sm">
                  <dt className="font-mono text-[0.6875rem] uppercase tracking-(--tracking-badge) text-muted-foreground">
                    Check interval
                  </dt>
                  <dd className="font-mono text-foreground">{domain.check_interval / 60} minutes</dd>
                </div>
                <div className="flex items-center justify-between text-sm">
                  <dt className="font-mono text-[0.6875rem] uppercase tracking-(--tracking-badge) text-muted-foreground">
                    Monitoring
                  </dt>
                  <dd>
                    <Badge variant={domain.is_active ? 'success' : 'pending'}>
                      {domain.is_active ? 'Active' : 'Paused'}
                    </Badge>
                  </dd>
                </div>
              </dl>
              <p className="mt-4 border-t border-border pt-4 text-sm text-muted-foreground">
                Interval and activation editing is managed through the API; contact your workspace
                admin to change surveillance cadence.
              </p>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
};
