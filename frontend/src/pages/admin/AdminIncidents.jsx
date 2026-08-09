import React, { useEffect, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { api } from '../../lib/api';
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
  const { isAdmin } = useAuth();
  const [incidents, setIncidents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [pagination, setPagination] = useState(null);
  const [filters, setFilters] = useState({ page: 1, type: '', severity: '' });

  const fetchIncidents = async () => {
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
      setError('Failed to load incidents.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { fetchIncidents(); }, [filters]);

  if (!isAdmin) {
    return (
      <Card>
        <CardContent className="p-8 text-center">
          <p className="font-mono text-[0.6875rem] uppercase tracking-(--tracking-header) text-status-down">
            Access denied
          </p>
        </CardContent>
      </Card>
    );
  }

  const columns = [
    {
      key: 'created_at',
      header: 'Timestamp',
      render: (inc) => (
        <span className="whitespace-nowrap font-mono text-[0.8rem] text-muted-foreground">
          {new Date(inc.created_at).toLocaleString()}
        </span>
      ),
    },
    {
      key: 'workspace_name',
      header: 'Workspace',
      render: (inc) => <span className="text-muted-foreground">{inc.workspace_name}</span>,
    },
    {
      key: 'domain_url',
      header: 'Domain',
      render: (inc) => (
        <span className="font-mono text-[0.8rem] font-medium text-foreground">{inc.domain_url}</span>
      ),
    },
    {
      key: 'type',
      header: 'Type',
      render: (inc) => <Badge variant={typeVariant(inc.type)}>{inc.type.replace('_', ' ')}</Badge>,
    },
    {
      key: 'severity',
      header: 'Severity',
      render: (inc) => <Badge variant={severityVariant(inc.severity)}>{inc.severity}</Badge>,
    },
    {
      key: 'details',
      header: 'Details',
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
        kicker="Command"
        title="All incidents"
        sub="System-wide incident log across all workspaces and domains."
        action={<Badge variant="default">Admin</Badge>}
      />

      {/* Filters */}
      <div className="flex flex-wrap items-end gap-4">
        <div className="space-y-2">
          <Label htmlFor="admin-type-filter">Type</Label>
          <Select
            value={filters.type || 'all'}
            onValueChange={(v) => setFilters({ ...filters, type: v === 'all' ? '' : v, page: 1 })}
          >
            <SelectTrigger id="admin-type-filter" className="w-[180px]">
              <SelectValue placeholder="All types" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All types</SelectItem>
              <SelectItem value="defacement">Defacement</SelectItem>
              <SelectItem value="downtime">Downtime</SelectItem>
              <SelectItem value="ssl_expiry">SSL expiry</SelectItem>
              <SelectItem value="ssl_warning">SSL warning</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-2">
          <Label htmlFor="admin-severity-filter">Severity</Label>
          <Select
            value={filters.severity || 'all'}
            onValueChange={(v) => setFilters({ ...filters, severity: v === 'all' ? '' : v, page: 1 })}
          >
            <SelectTrigger id="admin-severity-filter" className="w-[180px]">
              <SelectValue placeholder="All severities" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All severities</SelectItem>
              <SelectItem value="critical">Critical</SelectItem>
              <SelectItem value="high">High</SelectItem>
              <SelectItem value="medium">Medium</SelectItem>
              <SelectItem value="low">Low</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <p className="ms-auto font-mono text-[0.6875rem] uppercase tracking-(--tracking-badge) text-muted-foreground">
          Showing {incidents.length} of {pagination?.total || 0} incidents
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
          title: 'No incidents found',
          message: 'No incidents match the selected filters',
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
            Previous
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
            Next
          </Button>
        </div>
      )}
    </div>
  );
};
