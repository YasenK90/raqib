import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2 } from 'lucide-react';
import { api } from '../lib/api';
import { useQuery, keepPreviousData } from '@tanstack/react-query';
import { qk, currentWs } from '../lib/queryClient';
import { incidentSummary } from '../lib/incidentSummary';
import { useLocale } from '../contexts/LocaleContext';
import { toast } from 'sonner';
import { formatDateTime } from '../lib/format';
import { PageHeader } from '@/components/ui/page-header';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DataTable } from '@/components/ui/data-table';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

// DOSSIER REGISTER (CLAUDE.md v2.2 Phase 5). Logic preserved verbatim from
// Incidents.jsx.legacy (api.incidents.list with filters + pagination).

// API enum values are not display copy. These maps live at module scope
// beside the variant maps; callers resolve the key with t() at render.
const SEVERITY_KEY = {
  critical: 'incidents.severity.critical',
  high: 'incidents.severity.high',
  medium: 'incidents.severity.medium',
  low: 'incidents.severity.low',
};
const TYPE_KEY = {
  defacement: 'incidents.type.defacement',
  downtime: 'incidents.type.downtime',
  ssl_expiry: 'incidents.type.sslExpiry',
  ssl_warning: 'incidents.type.sslWarning',
  dns_change: 'incidents.type.dnsChange',
  domain_expiry: 'incidents.type.domainExpiry',
  whois_change: 'incidents.type.whoisChange',
  vulnerable_stack: 'incidents.type.vulnerableStack',
};
const STATE_KEY = {
  open: 'incidents.state.open',
  acknowledged: 'incidents.state.acknowledged',
  resolved: 'incidents.state.resolved',
};
const SUPPRESSION_KEY = {
  maintenance_window: 'incidents.suppressedReason.maintenanceWindow',
  quiet_hours: 'incidents.suppressedReason.quietHours',
  below_severity_threshold: 'incidents.suppressedReason.belowSeverity',
  channel_disabled: 'incidents.suppressedReason.channelDisabled',
  no_channel_configured: 'incidents.suppressedReason.noChannel',
};
const RESOLUTION_KEY = {
  recovered: 'incidents.resolution.recovered',
  accepted: 'incidents.resolution.accepted',
  false_positive: 'incidents.resolution.falsePositive',
};

function stateVariant(status) {
  // Resolved reads as healthy, open as the thing that needs attention.
  const map = { open: 'down', acknowledged: 'warning', resolved: 'healthy' };
  return map[status] || 'pending';
}

function severityVariant(sev) {
  const map = { critical: 'down', high: 'down', medium: 'warning', low: 'info' };
  return map[sev] || 'pending';
}



function typeVariant(type) {
  const map = { defacement: 'down', downtime: 'warning', ssl_expiry: 'warning', ssl_warning: 'info', vulnerable_stack: 'down' };
  return map[type] || 'pending';
}

export const Incidents = () => {
  const { t, plural, locale } = useLocale();
  const [filters, setFilters] = useState({ type: '', severity: '', status: '', page: 1 });
  const [exporting, setExporting] = useState(false);

  // keepPreviousData: filter/page changes keep the current table on screen.
  // The key carries workspace + filters; t is deliberately absent (data is
  // not localized, rendered strings recompute on locale change anyway).
  const ws = currentWs();
  const { data, isPending, error } = useQuery({
    queryKey: qk.incidents(ws, filters),
    queryFn: () => api.incidents.list({
      page: filters.page,
      limit: 20,
      ...(filters.type && { type: filters.type }),
      ...(filters.severity && { severity: filters.severity }),
      ...(filters.status && { status: filters.status })
    }),
    placeholderData: keepPreviousData,
  });
  const loading = isPending;
  const incidents = data?.incidents || [];
  const pagination = data?.pagination || null;

  // Server-rendered CSV export (same filters as the list, capped
  // server-side at INCIDENT_EXPORT_MAX_ROWS) — one source of truth for the
  // columns, so the file matches what the API knows, not what the page shows.
  const handleExportCsv = async () => {
    setExporting(true);
    try {
      const blob = await api.incidents.exportCsv({
        ...(filters.type && { type: filters.type }),
        ...(filters.severity && { severity: filters.severity }),
        ...(filters.status && { status: filters.status }),
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `incidents-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      toast.error(t('incidents.exportCsvFailed'));
    } finally {
      setExporting(false);
    }
  };

  const columns = [
    {
      key: 'created_at',
      header: t('incidents.timestamp'),
      render: (inc) => (
        <span className="whitespace-nowrap font-mono text-[0.8rem] text-muted-foreground">
          {formatDateTime(inc.created_at, locale)}
        </span>
      ),
    },
    {
      key: 'domain',
      header: t('incidents.domain'),
      render: (inc) => (
        <Link
          to={`/domains/${inc.domain.id}`}
          className="font-mono text-[0.8rem] font-medium text-status-info no-underline hover:text-foreground"
        >
          <span dir="ltr" className="inline-block text-start">{inc.domain.url}</span>
        </Link>
      ),
    },
    {
      key: 'type',
      header: t('common.type'),
      render: (inc) => <Badge variant={typeVariant(inc.type)}>{t(TYPE_KEY[inc.type] ?? 'common.type')}</Badge>,
    },
    {
      key: 'severity',
      header: t('incidents.severity'),
      render: (inc) => <Badge variant={severityVariant(inc.severity)}>{t(SEVERITY_KEY[inc.severity] ?? 'incidents.severity')}</Badge>,
    },
    {
      key: 'delivery',
      // Hidden on phones: 7 columns is a scroll-fest at 375px; delivery is
      // the least-critical one (the state column carries the action signal).
      className: 'hidden md:table-cell',
      header: t('incidents.delivery'),
      render: (inc) => {
        // What the dispatcher actually did, per the receipt it recorded:
        // delivered (when), suppressed (why), or no attempt yet.
        if (inc.notified_at) {
          return (
            <span className="whitespace-nowrap font-mono text-[0.75rem] text-status-healthy" title={t('incidents.deliveredAt', { when: formatDateTime(inc.notified_at, locale) })}>
              {t('incidents.delivered')}
            </span>
          );
        }
        if (inc.suppressed_reason) {
          return (
            <Badge variant="pending" title={t(SUPPRESSION_KEY[inc.suppressed_reason] ?? 'incidents.suppressed')}>
              {t(SUPPRESSION_KEY[inc.suppressed_reason] ?? 'incidents.suppressed')}
            </Badge>
          );
        }
        return <span className="font-mono text-[0.75rem] text-muted-foreground">—</span>;
      },
    },
    {
      key: 'status',
      header: t('incidents.state'),
      render: (inc) => (
        <div className="flex flex-col items-start gap-1">
          <Badge variant={stateVariant(inc.status)}>
            {t(STATE_KEY[inc.status] ?? 'incidents.state.open')}
          </Badge>
          {inc.resolution && (
            <span className="font-mono text-[0.6875rem] uppercase tracking-(--tracking-badge) text-muted-foreground">
              {t(RESOLUTION_KEY[inc.resolution] ?? inc.resolution)}
            </span>
          )}
          {/* Repeat detections fold into one incident, so the count is the only
              signal that a problem is ongoing rather than momentary. */}
          {inc.occurrence_count > 1 && (
            <span className="font-mono text-[0.6875rem] text-muted-foreground">
              {t('incidents.occurrences', { count: inc.occurrence_count })}
            </span>
          )}
        </div>
      ),
    },
    {
      key: 'details',
      header: t('incidents.details'),
      render: (inc) => (
        <span className="block max-w-[260px] truncate text-muted-foreground">
          {incidentSummary(inc, t)}
        </span>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        kicker={t('incidents.kicker')}
        title={t('incidents.title')}
        sub={t('incidents.subtitle')}
        action={(
          <Button variant="secondary" size="sm" onClick={handleExportCsv} disabled={exporting || loading}>
            {exporting ? t('common.working') : t('incidents.exportCsv')}
          </Button>
        )}
      />

      {/* Filters */}
      <div className="flex flex-wrap items-end gap-4">
        <div className="space-y-2">
          <Label htmlFor="filter-type">{t('common.type')}</Label>
          <Select
            value={filters.type || 'all'}
            onValueChange={(v) => setFilters({ ...filters, type: v === 'all' ? '' : v, page: 1 })}
          >
            <SelectTrigger id="filter-type" className="w-[180px]">
              <SelectValue placeholder={t('incidents.allTypes')} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t('incidents.allTypes')}</SelectItem>
              <SelectItem value="defacement">{t('incidents.type.defacement')}</SelectItem>
              <SelectItem value="downtime">{t('incidents.type.downtime')}</SelectItem>
              <SelectItem value="ssl_expiry">{t('incidents.type.sslExpiry')}</SelectItem>
              <SelectItem value="ssl_warning">{t('incidents.type.sslWarning')}</SelectItem>
              <SelectItem value="dns_change">{t('incidents.type.dnsChange')}</SelectItem>
              <SelectItem value="domain_expiry">{t('incidents.type.domainExpiry')}</SelectItem>
              <SelectItem value="whois_change">{t('incidents.type.whoisChange')}</SelectItem>
              <SelectItem value="vulnerable_stack">{t('incidents.type.vulnerableStack')}</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-2">
          <Label htmlFor="filter-severity">{t('incidents.severity')}</Label>
          <Select
            value={filters.severity || 'all'}
            onValueChange={(v) => setFilters({ ...filters, severity: v === 'all' ? '' : v, page: 1 })}
          >
            <SelectTrigger id="filter-severity" className="w-[180px]">
              <SelectValue placeholder={t('incidents.allSeverities')} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t('incidents.allSeverities')}</SelectItem>
              <SelectItem value="critical">{t('incidents.severity.critical')}</SelectItem>
              <SelectItem value="high">{t('incidents.severity.high')}</SelectItem>
              <SelectItem value="medium">{t('incidents.severity.medium')}</SelectItem>
              <SelectItem value="low">{t('incidents.severity.low')}</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-2">
          <Label htmlFor="filter-state">{t('incidents.state')}</Label>
          <Select
            value={filters.status || 'all'}
            onValueChange={(v) => setFilters({ ...filters, status: v === 'all' ? '' : v, page: 1 })}
          >
            <SelectTrigger id="filter-state" className="w-[180px]">
              <SelectValue placeholder={t('incidents.allStates')} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t('incidents.allStates')}</SelectItem>
              <SelectItem value="open">{t('incidents.state.open')}</SelectItem>
              <SelectItem value="acknowledged">{t('incidents.state.acknowledged')}</SelectItem>
              <SelectItem value="resolved">{t('incidents.state.resolved')}</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <p className="ms-auto font-mono text-[0.6875rem] uppercase tracking-(--tracking-badge) text-muted-foreground">
          {t('incidents.showing')} {t('incidents.countOf', { shown: incidents.length, total: pagination?.total || 0 })}{' '}
          {plural(pagination?.total || 0, { one: t('incidents.unit.one'), other: t('incidents.unit.other') })}
        </p>
      </div>

      <DataTable
        columns={columns}
        rows={incidents}
        loading={loading}
        error={error ? t('incidents.loadFailed') : null}
        rowKey="id"
        emptyState={{
          icon: CheckCircle2,
          title: t('empty.incidents'),
          message: t('incidents.emptyMessage'),
        }}
      />

      {/* Pagination */}
      {pagination && pagination.totalPages > 1 && (
        <div className="flex items-center justify-center gap-3">
          <Button
            variant="secondary"
            size="sm"
            disabled={pagination.page <= 1}
            onClick={() => setFilters((f) => ({ ...f, page: f.page - 1 }))}
          >
            {t('common.previousPage')}
          </Button>
          <span className="font-mono text-[0.6875rem] uppercase tracking-(--tracking-badge) text-muted-foreground">
            Page {pagination.page} of {pagination.totalPages}
          </span>
          <Button
            variant="secondary"
            size="sm"
            disabled={pagination.page >= pagination.totalPages}
            onClick={() => setFilters((f) => ({ ...f, page: f.page + 1 }))}
          >
            {t('common.nextPage')}
          </Button>
        </div>
      )}
    </div>
  );
};
