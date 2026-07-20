import React, { useEffect, useState, useCallback } from 'react';
import { useParams, Link } from 'react-router-dom';
import { api } from '../lib/api';
import { useAuth } from '../contexts/AuthContext';
import { Card, CardHeader, CardBody } from '../components/ui/Card';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { StatusDot } from '../components/ui/StatusDot';
import { Skeleton } from '../components/ui/SkeletonLoader';

/* ── Icons ── */
const ChevronLeftIcon = () => (
  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 19l-7-7 7-7" />
  </svg>
);

const ExternalLinkIcon = () => (
  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14" />
  </svg>
);

const RefreshIcon = () => (
  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
  </svg>
);

const CameraIcon = () => (
  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M3 9a2 2 0 012-2h.93a2 2 0 001.664-.89l.812-1.22A2 2 0 0110.07 4h3.86a2 2 0 011.664.89l.812 1.22A2 2 0 0018.07 7H19a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2V9z" />
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 13a3 3 0 11-6 0 3 3 0 016 0z" />
  </svg>
);

const ShieldIcon = () => (
  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
  </svg>
);

const LockIcon = () => (
  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
  </svg>
);

/* ── Severity → Badge variant ── */
function severityBadge(severity) {
  const map = {
    critical: 'danger',
    high: 'danger',
    medium: 'warning',
    low: 'info',
  };
  return map[severity] || 'neutral';
}

/* ── Incident type label ── */
function typeLabel(type) {
  const map = {
    downtime: 'Downtime',
    defacement: 'Defacement',
    ssl_expiry: 'SSL Expired',
    ssl_warning: 'SSL Warning',
  };
  return map[type] || type.replace(/_/g, ' ');
}


/* ═══════════════════════════════════════════════════════
   DOMAIN DETAIL PAGE
   ═══════════════════════════════════════════════════════ */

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

  /* ── On-demand check ── */
  const handleCheck = async () => {
    setCheckLoading(true);
    setCheckMessage('');
    try {
      const res = await api.domains.check(id);
      setCheckMessage(res.message || 'Check enqueued.');
      // Refresh domain data after a short delay to let the job process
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

  /* ── Baseline reset ── */
  const handleResetBaseline = async () => {
    setResetLoading(true);
    setResetError('');
    try {
      const res = await api.baselines.reset(id);
      setBaseline(res.baseline);
    } catch (err) {
      setResetError(err.message || 'Failed to reset baseline.');
    } finally {
      setResetLoading(false);
    }
  };

  /* ── Loading skeleton ── */
  if (loading) {
    return (
      <div className="max-w-6xl mx-auto space-y-6 animate-fade-in">
        <Skeleton className="h-6 w-64" />
        <Skeleton className="h-3.5 w-40 mt-2" />
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2">
            <Skeleton className="h-[400px] rounded-[var(--radius-lg)]" />
          </div>
          <div className="space-y-6">
            <Skeleton className="h-[200px] rounded-[var(--radius-lg)]" />
            <Skeleton className="h-[160px] rounded-[var(--radius-lg)]" />
          </div>
        </div>
      </div>
    );
  }

  if (!domain) {
    return (
      <div className="max-w-6xl mx-auto animate-fade-in">
        <Card>
          <CardBody>
            <p className="text-center text-text-tertiary py-8">Domain not found.</p>
            <div className="flex justify-center">
              <Link to="/domains"><Button variant="secondary" size="sm">Back to Domains</Button></Link>
            </div>
          </CardBody>
        </Card>
      </div>
    );
  }

  const sslDaysLeft = domain.ssl_expiry_at
    ? Math.max(0, Math.floor((new Date(domain.ssl_expiry_at) - Date.now()) / (1000 * 60 * 60 * 24)))
    : null;

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      {/* ── Page header ── */}
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4 animate-slide-up">
        <div>
          <Link to="/domains" className="hover-arrow inline-flex items-center gap-1.5 text-[0.8125rem] text-brand-400 hover:text-brand-300 transition-colors no-underline mb-3">
            <ChevronLeftIcon />
            Back to Domains
          </Link>
          <div className="flex items-center gap-3 flex-wrap">
            <StatusDot status={domain.last_status} size="lg" />
            <h1 className="font-display text-2xl font-bold tracking-tight break-all">{domain.url}</h1>
            <Badge variant={domain.is_active ? 'success' : 'neutral'} dot>
              {domain.is_active ? 'Active' : 'Paused'}
            </Badge>
          </div>
          {domain.client?.name && (
            <p className="text-text-secondary text-sm mt-1">Client: {domain.client.name}</p>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0 animate-slide-up stagger-1">
          <Button variant="primary" size="md" loading={checkLoading} onClick={handleCheck}>
            <RefreshIcon />
            Check Now
          </Button>
          <a href={domain.url} target="_blank" rel="noreferrer" className="no-underline">
            <Button variant="secondary" size="md">
              <ExternalLinkIcon />
              Visit Site
            </Button>
          </a>
        </div>
      </div>

      {/* Check feedback */}
      {checkMessage && (
        <div role="alert" className="px-4 py-2.5 rounded-[var(--radius-sm)] bg-brand-500/10 border border-brand-500/20 text-brand-300 text-[0.8125rem] animate-slide-down">
          {checkMessage}
        </div>
      )}

      {/* ── Main grid ── */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Incident Timeline — 2/3 */}
        <div className="lg:col-span-2 space-y-6">
          <Card className="animate-slide-up stagger-2">
            <CardHeader>
              <h2 className="font-display text-base font-semibold">Incident History</h2>
            </CardHeader>
            <CardBody>
              {domain.incidents?.length > 0 ? (
                <div className="relative ml-3 border-l border-border-default timeline-line">
                  <div className="space-y-6">
                    {domain.incidents.map((incident, i) => (
                      <div key={incident.id} className="relative pl-6 animate-slide-in-right" style={{ animationDelay: `${300 + i * 80}ms` }}>
                        {/* Timeline dot */}
                        <div className={`absolute -left-[5px] top-1 w-2.5 h-2.5 rounded-full border-2 border-surface-1
                          ${incident.severity === 'critical' || incident.severity === 'high'
                            ? 'bg-danger'
                            : incident.severity === 'medium'
                              ? 'bg-warning'
                              : 'bg-info'
                          }`}
                        />

                        <div className="flex items-center gap-2 mb-1 flex-wrap">
                          <Badge variant={severityBadge(incident.severity)}>
                            {typeLabel(incident.type)}
                          </Badge>
                          <span className="text-[0.75rem] text-text-tertiary">
                            {new Date(incident.created_at).toLocaleString()}
                          </span>
                        </div>

                        <p className="text-[0.8125rem] text-text-secondary mb-2">
                          {incident.type === 'defacement' && `Visual variance: ${incident.details?.variance?.toFixed(1)}%`}
                          {incident.type === 'downtime' && `Status code: ${incident.details?.status_code || 'Timeout'}`}
                          {incident.type?.includes('ssl') && incident.details?.message}
                        </p>

                        {incident.screenshot_url && (
                          <a
                            href={incident.screenshot_url}
                            target="_blank"
                            rel="noreferrer"
                            className="block max-w-[320px] rounded-[var(--radius-sm)] overflow-hidden border border-border-default
                                       hover:border-border-hover transition-colors"
                          >
                            <img src={incident.screenshot_url} alt="Incident screenshot" className="w-full h-auto block" />
                          </a>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <p className="text-[0.8125rem] text-text-tertiary text-center py-6">No incidents recorded yet.</p>
              )}
            </CardBody>
          </Card>

          {/* 30-Day Uptime History */}
          <Card className="animate-slide-up stagger-3">
            <CardHeader>
              <div className="flex items-center justify-between w-full">
                <h2 className="font-display text-base font-semibold">30-Day Uptime History</h2>
                {uptimeDays.length > 0 && (() => {
                  const avg = uptimeDays.reduce((s, d) => s + d.uptime, 0) / uptimeDays.length;
                  return (
                    <Badge variant={avg >= 99.5 ? 'success' : avg >= 95 ? 'warning' : 'danger'} dot>
                      {avg.toFixed(2)}% avg
                    </Badge>
                  );
                })()}
              </div>
            </CardHeader>
            <CardBody>
              {uptimeDays.length > 0 ? (
                <div>
                  <div className="flex items-end gap-[3px]" style={{ height: '180px' }}>
                    {uptimeDays.map(({ date, uptime, downtime_minutes }, i) => {
                      const pct = Math.max((uptime / 100) * 100, 4);
                      const isFullUp = uptime >= 100;
                      const isLow = uptime < 99;
                      return (
                        <div key={date} className="flex-1 flex flex-col items-center gap-1 group relative">
                          <div
                            className="w-full rounded-t-[var(--radius-xs)] min-h-[4px] bar-animate transition-all duration-[var(--duration-normal)]
                                       group-hover:opacity-100"
                            style={{
                              height: `${pct}%`,
                              background: isLow
                                ? 'linear-gradient(to top, var(--color-danger), var(--color-warning))'
                                : isFullUp
                                  ? 'linear-gradient(to top, var(--color-success), #6ee7b7)'
                                  : 'linear-gradient(to top, var(--color-warning), var(--color-success))',
                              opacity: isFullUp ? 0.7 : 0.9,
                              animationDelay: `${400 + i * 25}ms`,
                            }}
                            title={`${date}: ${uptime}% uptime${downtime_minutes > 0 ? ` (${downtime_minutes}m down)` : ''}`}
                          />
                          <span className="text-text-tertiary text-[0.6rem] truncate w-full text-center hidden sm:block">
                            {new Date(date + 'T00:00:00').toLocaleDateString('en-US', { day: 'numeric' })}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                  {/* X-axis month labels */}
                  <div className="flex justify-between mt-1 px-1">
                    <span className="text-[0.65rem] text-text-tertiary">
                      {new Date(uptimeDays[0].date + 'T00:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
                    </span>
                    <span className="text-[0.65rem] text-text-tertiary">
                      {new Date(uptimeDays[uptimeDays.length - 1].date + 'T00:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
                    </span>
                  </div>
                </div>
              ) : (
                <div className="flex items-center justify-center" style={{ height: '180px' }}>
                  <p className="text-text-tertiary text-sm">No uptime data available yet.</p>
                </div>
              )}
            </CardBody>
          </Card>
        </div>

        {/* Sidebar — 1/3 */}
        <div className="space-y-6">
          {/* Status Overview */}
          <Card className="animate-slide-up stagger-2">
            <CardHeader>
              <div className="flex items-center gap-2">
                <ShieldIcon />
                <h3 className="font-display text-base font-semibold">Status Overview</h3>
              </div>
            </CardHeader>
            <CardBody>
              <div className="space-y-3.5">
                <div className="flex justify-between text-[0.8125rem]">
                  <span className="text-text-tertiary">Current Status</span>
                  <div className="flex items-center gap-2">
                    <StatusDot status={domain.last_status} />
                    <span className="font-medium text-text-primary capitalize">{domain.last_status || 'Unknown'}</span>
                  </div>
                </div>
                <div className="flex justify-between text-[0.8125rem]">
                  <span className="text-text-tertiary">Check Interval</span>
                  <span className="font-medium text-text-primary">{domain.check_interval / 60} min</span>
                </div>
                <div className="flex justify-between text-[0.8125rem]">
                  <span className="text-text-tertiary">Last Checked</span>
                  <span className="font-medium text-text-primary">
                    {domain.last_checked_at ? new Date(domain.last_checked_at).toLocaleTimeString() : 'Never'}
                  </span>
                </div>
                <div className="flex justify-between text-[0.8125rem]">
                  <span className="text-text-tertiary">Consecutive Failures</span>
                  <span className={`font-medium ${domain.consecutive_failures > 0 ? 'text-danger' : 'text-text-primary'}`}>
                    {domain.consecutive_failures}
                  </span>
                </div>
              </div>
            </CardBody>
          </Card>

          {/* SSL Certificate */}
          <Card className="animate-slide-up stagger-3">
            <CardHeader>
              <div className="flex items-center gap-2">
                <LockIcon />
                <h3 className="font-display text-base font-semibold">SSL Certificate</h3>
              </div>
            </CardHeader>
            <CardBody>
              {domain.ssl_expiry_at ? (
                <div className="space-y-3.5">
                  <div className="flex justify-between text-[0.8125rem]">
                    <span className="text-text-tertiary">Expires On</span>
                    <span className="font-medium text-text-primary">
                      {new Date(domain.ssl_expiry_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
                    </span>
                  </div>
                  <div className="flex justify-between text-[0.8125rem]">
                    <span className="text-text-tertiary">Days Remaining</span>
                    <Badge variant={sslDaysLeft <= 14 ? (sslDaysLeft <= 3 ? 'danger' : 'warning') : 'success'} dot>
                      {sslDaysLeft} days
                    </Badge>
                  </div>
                </div>
              ) : (
                <p className="text-[0.8125rem] text-text-tertiary text-center py-2">No SSL data available yet.</p>
              )}
            </CardBody>
          </Card>

          {/* Baseline Management */}
          <Card className="animate-slide-up stagger-4">
            <CardHeader>
              <div className="flex items-center gap-2">
                <CameraIcon />
                <h3 className="font-display text-base font-semibold">Baseline</h3>
              </div>
            </CardHeader>
            <CardBody>
              {baseline?.has_baseline ? (
                <div className="space-y-4">
                  {/* Screenshot */}
                  {baseline.screenshot_url && (
                    <a
                      href={baseline.screenshot_url}
                      target="_blank"
                      rel="noreferrer"
                      className="block rounded-[var(--radius-sm)] overflow-hidden border border-border-default
                                 hover:border-border-hover transition-colors"
                    >
                      <img src={baseline.screenshot_url} alt={`Baseline screenshot for ${domain.url}`} className="w-full h-auto block" />
                    </a>
                  )}

                  {/* Hash */}
                  <div className="flex justify-between text-[0.8125rem]">
                    <span className="text-text-tertiary">Hash</span>
                    <span className="font-mono text-text-secondary text-[0.75rem] truncate max-w-[140px]" title={baseline.hash}>
                      {baseline.hash}
                    </span>
                  </div>

                  {/* Set at */}
                  <div className="flex justify-between text-[0.8125rem]">
                    <span className="text-text-tertiary">Captured</span>
                    <span className="font-medium text-text-primary">
                      {new Date(baseline.set_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
                    </span>
                  </div>

                  {/* Reset button */}
                  {canResetBaseline ? (
                    <Button variant="outline" size="sm" className="w-full" loading={resetLoading} onClick={handleResetBaseline}>
                      <RefreshIcon />
                      Reset Baseline
                    </Button>
                  ) : (
                    <p className="text-[0.6875rem] text-text-tertiary text-center">
                      Only workspace owners and admins can reset baselines.
                    </p>
                  )}

                  {resetError && (
                    <p role="alert" className="text-[0.75rem] text-danger text-center">{resetError}</p>
                  )}
                </div>
              ) : (
                <div className="text-center py-3 space-y-3">
                  <p className="text-[0.8125rem] text-text-tertiary">
                    No baseline captured yet. One will be set automatically on the next check.
                  </p>
                  {canResetBaseline && (
                    <Button variant="outline" size="sm" loading={resetLoading} onClick={handleResetBaseline}>
                      <CameraIcon />
                      Capture Now
                    </Button>
                  )}
                  {resetError && (
                    <p role="alert" className="text-[0.75rem] text-danger">{resetError}</p>
                  )}
                </div>
              )}
            </CardBody>
          </Card>
        </div>
      </div>
    </div>
  );
};
