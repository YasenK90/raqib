import React, { useEffect, useState, useCallback } from 'react';
import { AlertTriangle } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { api } from '../../lib/api';
import { useLocale } from '../../contexts/LocaleContext';
import { formatDateTime } from '../../lib/format';
import { PageHeader } from '@/components/ui/page-header';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { DataTable } from '@/components/ui/data-table';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

// DOSSIER REGISTER (CLAUDE.md v2.2 Phase 7). Logic preserved verbatim from
// AdminIncidents.jsx.legacy (api.admin.incidents with type/severity filters + pagination).

function severityVariant(sev) {
  const map = { critical: 'down', high: 'down', medium: 'warning', low: 'info' };
  return map[sev] || 'pending';
}

function typeVariant(type) {
  const map = { defacement: 'down', downtime: 'warning', ssl_expiry: 'warning', ssl_warning: 'info' };
  return map[type] || 'pending';
}

export const AdminIncidents = () => {
  const { t, locale } = useLocale();
  const { isAdmin } = useAuth();
  const [incidents, setIncidents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [pagination, setPagination] = useState(null);
  const [filters, setFilters] = useState({ page: 1, type: '', severity: '' });

  const fetchIncidents = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const params = { page: filters.page, limit: 25 };
      if (filters.type) params.type = filters.type;
      if (filters.severity) params.severity = filters.severity;
      const data = await api.admin.incidents(params);
      setIncidents(data.incidents || []);
      setPagination(data.pagination);
    } catch (err) {
      console.error(err);
      setError(t('admin.loadIncidentsFailed'));
    } finally {
      setLoading(false);
    }
  }, [filters, t]);

  useEffect(() => { fetchIncidents(); }, [fetchIncidents]);

  if (!isAdmin) {
    return (
      <Card>
        <CardContent className="p-8 text-center">
          <p className="font-mono text-[0.6875rem] uppercase tracking-(--tracking-header) text-status-down">
            {t('admin.accessDenied')}
          </p>
        </CardContent>
      </Card>
    );
  }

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
      key: 'workspace_name',
      header: t('admin.workspace'),
      render: (inc) => <span className="text-muted-foreground">{inc.workspace_name}</span>,
    },
    {
      key: 'domain_url',
      header: t('incidents.domain'),
      render: (inc) => (
        <span className="font-mono text-[0.8rem] font-medium text-foreground">{inc.domain_url}</span>
      ),
    },
    {
      key: 'type',
      header: t('common.type'),
      render: (inc) => <Badge variant={typeVariant(inc.type)}>{inc.type.replace('_', ' ')}</Badge>,
    },
    {
      key: 'severity',
      header: t('incidents.severity'),
      render: (inc) => <Badge variant={severityVariant(inc.severity)}>{inc.severity}</Badge>,
    },
    {
      key: 'details',
      header: t('incidents.details'),
      render: (inc) => (
        <span className="block max-w-[180px] truncate text-muted-foreground">
          {inc.type === 'defacement' && `Variance: ${inc.details?.variance?.toFixed(1)}%`}
          {inc.type === 'downtime' && `Status: ${inc.details?.status_code || 'Timeout'}`}
          {inc.type?.includes('ssl') && inc.details?.message}
        </span>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        kicker={t('admin.kicker')}
        title={t('admin.allIncidents')}
        sub={t('admin.allIncidentsSubtitle')}
        action={<Badge variant="default">{t('nav.section.admin')}</Badge>}
      />

      {/* Filters */}
      <div className="flex flex-wrap items-end gap-4">
        <div className="space-y-2">
          <Label htmlFor="admin-type-filter">{t('common.type')}</Label>
          <Select
            value={filters.type || 'all'}
            onValueChange={(v) => setFilters({ ...filters, type: v === 'all' ? '' : v, page: 1 })}
          >
            <SelectTrigger id="admin-type-filter" className="w-[180px]">
              <SelectValue placeholder={t('incidents.allTypes')} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t('incidents.allTypes')}</SelectItem>
              <SelectItem value="defacement">{t('incidents.type.defacement')}</SelectItem>
              <SelectItem value="downtime">{t('incidents.type.downtime')}</SelectItem>
              <SelectItem value="ssl_expiry">{t('incidents.type.sslExpiry')}</SelectItem>
              <SelectItem value="ssl_warning">{t('domains.status.sslWarning')}</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-2">
          <Label htmlFor="admin-severity-filter">{t('incidents.severity')}</Label>
          <Select
            value={filters.severity || 'all'}
            onValueChange={(v) => setFilters({ ...filters, severity: v === 'all' ? '' : v, page: 1 })}
          >
            <SelectTrigger id="admin-severity-filter" className="w-[180px]">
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
        <p className="ms-auto font-mono text-[0.6875rem] uppercase tracking-(--tracking-badge) text-muted-foreground">
          {t('common.showingOf', { shown: incidents.length, total: pagination?.total || 0, unit: t('incidents.unit.other') })}
        </p>
      </div>

      <DataTable
        columns={columns}
        rows={incidents}
        loading={loading}
        error={error}
        rowKey="id"
        emptyState={{
          icon: AlertTriangle,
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
            {t('common.previous')}
          </Button>
          <span className="font-mono text-[0.6875rem] uppercase tracking-(--tracking-badge) text-muted-foreground">
            {t('common.pageOf', { page: pagination.page, pages: pagination.totalPages })}
          </span>
          <Button
            variant="secondary"
            size="sm"
            disabled={pagination.page >= pagination.totalPages}
            onClick={() => setFilters((f) => ({ ...f, page: f.page + 1 }))}
          >
            {t('common.next')}
          </Button>
        </div>
      )}
    </div>
  );
};
