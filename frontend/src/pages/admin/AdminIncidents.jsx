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

function severityVariant(sev) {
  const map = { critical: 'danger', high: 'danger', medium: 'warning', low: 'neutral' };
  return map[sev] || 'neutral';
}

function typeVariant(type) {
  const map = { defacement: 'danger', downtime: 'warning', ssl_expiry: 'warning', ssl_warning: 'info' };
  return map[type] || 'neutral';
}

export const AdminIncidents = () => {
  const { isAdmin } = useAuth();
  const [incidents, setIncidents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [pagination, setPagination] = useState(null);
  const [filters, setFilters] = useState({ page: 1, type: '', severity: '' });

  const fetchIncidents = async () => {
    try {
      setLoading(true);
      const params = { page: filters.page, limit: 25 };
      if (filters.type) params.type = filters.type;
      if (filters.severity) params.severity = filters.severity;
      const data = await api.admin.incidents(params);
      setIncidents(data.incidents || []);
      setPagination(data.pagination);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { fetchIncidents(); }, [filters]);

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
          <h1 className="font-display text-[1.75rem] font-bold tracking-tight">All Incidents</h1>
          <Badge variant="brand">ADMIN</Badge>
        </div>
        <p className="text-text-secondary text-sm mt-1">System-wide incident log across all agencies and domains.</p>
      </div>

      {/* ── Filters ── */}
      <Card>
        <CardBody className="flex flex-wrap gap-4 items-end">
          <div className="flex flex-col gap-1.5">
            <label className="text-[0.8125rem] font-medium text-text-secondary">Type</label>
            <select
              className={selectClass}
              style={selectBg}
              value={filters.type}
              onChange={e => setFilters({ ...filters, type: e.target.value, page: 1 })}
            >
              <option value="">All Types</option>
              <option value="defacement">Defacement</option>
              <option value="downtime">Downtime</option>
              <option value="ssl_expiry">SSL Expiry</option>
              <option value="ssl_warning">SSL Warning</option>
            </select>
          </div>
          <div className="flex flex-col gap-1.5">
            <label className="text-[0.8125rem] font-medium text-text-secondary">Severity</label>
            <select
              className={selectClass}
              style={selectBg}
              value={filters.severity}
              onChange={e => setFilters({ ...filters, severity: e.target.value, page: 1 })}
            >
              <option value="">All Severities</option>
              <option value="critical">Critical</option>
              <option value="high">High</option>
              <option value="medium">Medium</option>
              <option value="low">Low</option>
            </select>
          </div>
          <div className="ml-auto text-[0.8125rem] text-text-secondary">
            Showing {incidents.length} of {pagination?.total || 0} incidents
          </div>
        </CardBody>
      </Card>

      {/* ── Table ── */}
      <Card className="overflow-hidden">
        {loading ? (
          <CardBody className="py-12 text-center">
            <p className="text-text-secondary">Loading incidents...</p>
          </CardBody>
        ) : incidents.length === 0 ? (
          <CardBody className="py-12 flex flex-col items-center text-center">
            <h3 className="font-display text-base font-semibold mb-1">No incidents found</h3>
            <p className="text-text-tertiary text-[0.8125rem]">No incidents match the selected filters.</p>
          </CardBody>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse">
              <thead>
                <tr>
                  {['Timestamp', 'Agency', 'Domain', 'Type', 'Severity', 'Details'].map(h => (
                    <th key={h} className="text-left px-5 py-3 text-text-tertiary font-medium text-xs uppercase tracking-wider border-b border-border-default bg-surface-0">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {incidents.map(inc => (
                  <tr key={inc.id} className="transition-colors duration-[var(--duration-fast)] hover:bg-surface-2/50">
                    <td className="px-5 py-3.5 border-b border-white/[0.03] text-[0.8125rem] text-text-secondary whitespace-nowrap">
                      {new Date(inc.created_at).toLocaleString()}
                    </td>
                    <td className="px-5 py-3.5 border-b border-white/[0.03] text-[0.8125rem] text-text-secondary">
                      {inc.agency_name}
                    </td>
                    <td className="px-5 py-3.5 border-b border-white/[0.03] text-[0.8125rem] font-medium">
                      {inc.domain_url}
                    </td>
                    <td className="px-5 py-3.5 border-b border-white/[0.03] text-[0.8125rem]">
                      <Badge variant={typeVariant(inc.type)} dot>
                        {inc.type.replace('_', ' ')}
                      </Badge>
                    </td>
                    <td className="px-5 py-3.5 border-b border-white/[0.03] text-[0.8125rem]">
                      <Badge variant={severityVariant(inc.severity)}>
                        {inc.severity}
                      </Badge>
                    </td>
                    <td className="px-5 py-3.5 border-b border-white/[0.03] text-[0.8125rem] text-text-secondary truncate max-w-[180px]">
                      {inc.type === 'defacement' && `Variance: ${inc.details?.variance?.toFixed(1)}%`}
                      {inc.type === 'downtime' && `Status: ${inc.details?.status_code || 'Timeout'}`}
                      {inc.type?.includes('ssl') && inc.details?.message}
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
