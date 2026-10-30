import React, { useEffect, useState, useCallback } from 'react';
import { Globe } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { api } from '../../lib/api';
import { useLocale } from '../../contexts/LocaleContext';
import { formatDateTime } from '../../lib/format';
import { PageHeader } from '@/components/ui/page-header';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { DataTable } from '@/components/ui/data-table';
import { StatusDot } from '@/components/ui/status-dot';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

// DOSSIER REGISTER (CLAUDE.md v2.2 Phase 7). Logic preserved verbatim from
// AdminDomains.jsx.legacy (api.admin.domains with status filter + pagination).

function statusVariant(status) {
  const map = { healthy: 'success', down: 'down', defaced: 'down', ssl_warning: 'warning', pending: 'pending' };
  return map[status] || 'pending';
}

function statusLabel(status) {
  const map = { healthy: 'Online', down: 'Offline', defaced: 'Defaced', ssl_warning: 'SSL Warning', pending: 'Pending' };
  return map[status] || 'Pending';
}

export const AdminDomains = () => {
  const { t, locale } = useLocale();
  const { isAdmin } = useAuth();
  const [domains, setDomains] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [pagination, setPagination] = useState(null);
  const [filters, setFilters] = useState({ page: 1, status: '' });

  const fetchDomains = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const params = { page: filters.page, limit: 25 };
      if (filters.status) params.status = filters.status;
      const data = await api.admin.domains(params);
      setDomains(data.domains || []);
      setPagination(data.pagination);
    } catch (err) {
      console.error(err);
      setError(t('admin.loadDomainsFailed'));
    } finally {
      setLoading(false);
    }
  }, [filters, t]);

  useEffect(() => { fetchDomains(); }, [fetchDomains]);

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
      key: 'url',
      header: t('domains.url'),
      render: (domain) => (
        <div className="flex items-center gap-2 font-medium text-foreground">
          <StatusDot status={domain.last_status || 'unknown'} />
          <span dir="ltr" className="inline-block text-start font-mono text-[0.8rem]">{domain.url}</span>
        </div>
      ),
    },
    {
      key: 'workspace_name',
      header: t('admin.workspace'),
      render: (domain) => <span className="text-muted-foreground">{domain.workspace_name}</span>,
    },
    {
      key: 'status',
      header: t('common.status'),
      render: (domain) => (
        <Badge variant={statusVariant(domain.last_status)}>
          {statusLabel(domain.last_status)}
        </Badge>
      ),
    },
    {
      key: 'is_active',
      header: t('common.active'),
      render: (domain) =>
        domain.is_active ? <Badge variant="success">{t('common.yes')}</Badge> : <Badge variant="pending">{t('domains.paused')}</Badge>,
    },
    {
      key: 'consecutive_failures',
      header: t('admin.failures'),
      render: (domain) => (
        <span
          className={
            domain.consecutive_failures > 0
              ? 'font-mono text-[0.8rem] font-semibold text-status-down'
              : 'font-mono text-[0.8rem] text-muted-foreground'
          }
        >
          {domain.consecutive_failures}
        </span>
      ),
    },
    {
      key: 'last_checked_at',
      header: t('domains.lastChecked'),
      render: (domain) => (
        <span className="whitespace-nowrap font-mono text-[0.8rem] text-muted-foreground">
          {domain.last_checked_at ? formatDateTime(domain.last_checked_at, locale) : t('domains.never')}
        </span>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        kicker={t('admin.kicker')}
        title={t('admin.allDomains')}
        sub={t('admin.allDomainsSubtitle')}
        action={<Badge variant="default">{t('nav.section.admin')}</Badge>}
      />

      {/* Filters */}
      <div className="flex flex-wrap items-end gap-4">
        <div className="space-y-2">
          <Label htmlFor="admin-status-filter">{t('domains.status.filter')}</Label>
          <Select
            value={filters.status || 'all'}
            onValueChange={(v) => setFilters({ ...filters, status: v === 'all' ? '' : v, page: 1 })}
          >
            <SelectTrigger id="admin-status-filter" className="w-[180px]">
              <SelectValue placeholder={t('domains.status.all')} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t('domains.status.all')}</SelectItem>
              <SelectItem value="healthy">{t('domains.status.online')}</SelectItem>
              <SelectItem value="down">{t('domains.status.offline')}</SelectItem>
              <SelectItem value="defaced">{t('domains.status.defaced')}</SelectItem>
              <SelectItem value="ssl_warning">{t('domains.status.sslWarning')}</SelectItem>
              <SelectItem value="pending">{t('domains.status.pending')}</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <p className="ms-auto font-mono text-[0.6875rem] uppercase tracking-(--tracking-badge) text-muted-foreground">
          {t('common.showingOf', { shown: domains.length, total: pagination?.total || 0, unit: t('domains.unit.other') })}
        </p>
      </div>

      <DataTable
        columns={columns}
        rows={domains}
        loading={loading}
        error={error}
        rowKey="id"
        emptyState={{
          icon: Globe,
          title: t('admin.emptyDomains'),
          message: t('admin.emptyDomainsMessage'),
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
