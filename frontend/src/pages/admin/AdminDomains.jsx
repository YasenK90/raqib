import React, { useEffect, useState } from 'react';
import { useAuth } from '../../contexts/AuthContext';
import { api } from '../../lib/api';
import { Card, CardBody } from '../../components/ui/Card';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { PageHeader } from '../../components/ui/PageHeader';
import { StatusDot } from '../../components/ui/StatusDot';

/* ── (select classes removed – using global form-select utility) ── */

function statusVariant(status) {
  const map = { healthy: 'success', down: 'danger', defaced: 'danger', ssl_warning: 'warning', pending: 'neutral' };
  return map[status] || 'neutral';
}

function statusLabel(status) {
  const map = { healthy: 'Online', down: 'Offline', defaced: 'Defaced', ssl_warning: 'SSL Warning', pending: 'Pending' };
  return map[status] || 'Pending';
}

export const AdminDomains = () => {
  const { isAdmin } = useAuth();
  const [domains, setDomains] = useState([]);
  const [loading, setLoading] = useState(true);
  const [pagination, setPagination] = useState(null);
  const [filters, setFilters] = useState({ page: 1, status: '' });

  const fetchDomains = async () => {
    try {
      setLoading(true);
      const params = { page: filters.page, limit: 25 };
      if (filters.status) params.status = filters.status;
      const data = await api.admin.domains(params);
      setDomains(data.domains || []);
      setPagination(data.pagination);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { fetchDomains(); }, [filters]);

  if (!isAdmin) {
    return (
      <Card>
        <CardBody className="text-center py-8">
          <p className="text-danger font-bold">Access Denied</p>
        </CardBody>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      {/* ── Page header ── */}
      <PageHeader
        title="All Domains"
        subtitle="Every domain monitored on the platform across all agencies."
      >
        <Badge variant="brand">ADMIN</Badge>
      </PageHeader>

      {/* ── Filters ── */}
      <div className="flex flex-wrap gap-4 items-end animate-slide-down">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="admin-status-filter" className="text-[0.8125rem] font-medium text-text-secondary">Status Filter</label>
          <select
            id="admin-status-filter"
            className="form-select"
            value={filters.status}
            onChange={e => setFilters({ ...filters, status: e.target.value, page: 1 })}
          >
            <option value="">All Statuses</option>
            <option value="healthy">Online</option>
            <option value="down">Offline</option>
            <option value="defaced">Defaced</option>
            <option value="ssl_warning">SSL Warning</option>
            <option value="pending">Pending</option>
          </select>
        </div>
        <div className="ml-auto text-[0.8125rem] text-text-secondary">
          Showing {domains.length} of {pagination?.total || 0} domains
        </div>
      </div>

      {/* ── Table ── */}
      <Card className="overflow-hidden animate-slide-up stagger-2">
        {loading ? (
          <CardBody className="py-12 text-center">
            <p className="text-text-secondary">Loading domains...</p>
          </CardBody>
        ) : domains.length === 0 ? (
          <CardBody className="py-12 flex flex-col items-center text-center">
            <h3 className="font-display text-base font-semibold mb-1">No domains found</h3>
            <p className="text-text-tertiary text-[0.8125rem]">No domains match the selected filters.</p>
          </CardBody>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse">
              <thead>
                <tr>
                  {['URL', 'Agency', 'Status', 'Active', 'Failures', 'Last Checked'].map(h => (
                    <th key={h} className="text-left px-5 py-3 text-text-tertiary font-medium text-xs uppercase tracking-wider border-b border-border-default bg-surface-0">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {domains.map((domain, i) => (
                  <tr key={domain.id} className="table-row-enter transition-colors duration-[var(--duration-fast)] hover:bg-surface-2/50" style={{ animationDelay: `${i * 40}ms` }}>
                    <td className="px-5 py-3.5 border-b border-white/[0.03] text-[0.8125rem] font-medium">
                      <div className="flex items-center gap-2">
                        <StatusDot status={domain.last_status} />
                        {domain.url}
                      </div>
                    </td>
                    <td className="px-5 py-3.5 border-b border-white/[0.03] text-[0.8125rem] text-text-secondary">{domain.agency_name}</td>
                    <td className="px-5 py-3.5 border-b border-white/[0.03] text-[0.8125rem]">
                      <Badge variant={statusVariant(domain.last_status)} dot>
                        {statusLabel(domain.last_status)}
                      </Badge>
                    </td>
                    <td className="px-5 py-3.5 border-b border-white/[0.03] text-[0.8125rem]">
                      {domain.is_active
                        ? <Badge variant="success">Yes</Badge>
                        : <Badge variant="neutral">Paused</Badge>
                      }
                    </td>
                    <td className={`px-5 py-3.5 border-b border-white/[0.03] text-[0.8125rem] ${domain.consecutive_failures > 0 ? 'text-danger font-bold' : 'text-text-secondary'}`}>
                      {domain.consecutive_failures}
                    </td>
                    <td className="px-5 py-3.5 border-b border-white/[0.03] text-[0.8125rem] text-text-secondary whitespace-nowrap">
                      {domain.last_checked_at ? new Date(domain.last_checked_at).toLocaleString() : 'Never'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* ── Pagination ── */}
      {pagination && pagination.totalPages > 1 && (
        <div className="flex justify-center items-center gap-3">
          <Button
            variant="secondary"
            size="sm"
            disabled={pagination.page <= 1}
            onClick={() => setFilters(f => ({ ...f, page: f.page - 1 }))}
          >
            Previous
          </Button>
          <span className="text-[0.8125rem] text-text-secondary">
            Page {pagination.page} of {pagination.totalPages}
          </span>
          <Button
            variant="secondary"
            size="sm"
            disabled={pagination.page >= pagination.totalPages}
            onClick={() => setFilters(f => ({ ...f, page: f.page + 1 }))}
          >
            Next
          </Button>
        </div>
      )}
    </div>
  );
};
