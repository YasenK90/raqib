import React, { useEffect, useState } from 'react';
import { useAuth } from '../../contexts/AuthContext';
import { api } from '../../lib/api';
import { Card, CardBody } from '../../components/ui/Card';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';

/* ── Shared select classes ── */
const selectClass =
  "bg-surface-0 border border-border-default rounded-[var(--radius-sm)] px-3 py-1.5 text-sm text-text-primary outline-none transition-all duration-[var(--duration-fast)] focus:border-border-focus focus:bg-surface-1 focus:shadow-[0_0_0_3px_rgba(99,102,241,0.15)] appearance-none pr-8";

const selectBg = {
  backgroundImage: "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' fill='none' viewBox='0 0 20 20'%3E%3Cpath stroke='%2394a3b8' stroke-linecap='round' stroke-linejoin='round' stroke-width='1.5' d='m6 8 4 4 4-4'/%3E%3C/svg%3E\")",
  backgroundPosition: 'right 0.5rem center',
  backgroundRepeat: 'no-repeat',
  backgroundSize: '1.25rem',
};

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
    <div className="space-y-6 animate-fade-in">
      {/* ── Page header ── */}
      <div>
        <div className="flex items-center gap-3">
          <h1 className="font-display text-[1.75rem] font-bold tracking-tight">All Domains</h1>
          <Badge variant="brand">ADMIN</Badge>
        </div>
        <p className="text-text-secondary text-sm mt-1">Every domain monitored on the platform across all agencies.</p>
      </div>

      {/* ── Filters ── */}
      <Card>
        <CardBody className="flex flex-wrap gap-4 items-end">
          <div className="flex flex-col gap-1.5">
            <label className="text-[0.8125rem] font-medium text-text-secondary">Status Filter</label>
            <select
              className={selectClass}
              style={selectBg}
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
        </CardBody>
      </Card>

      {/* ── Table ── */}
      <Card className="overflow-hidden">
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
                {domains.map(domain => (
                  <tr key={domain.id} className="transition-colors duration-[var(--duration-fast)] hover:bg-surface-2/50">
                    <td className="px-5 py-3.5 border-b border-white/[0.03] text-[0.8125rem] font-medium">{domain.url}</td>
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
