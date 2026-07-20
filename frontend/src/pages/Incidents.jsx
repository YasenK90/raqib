import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../lib/api';
import { Card, CardBody } from '../components/ui/Card';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { PageHeader } from '../components/ui/PageHeader';
import { EmptyState } from '../components/ui/EmptyState';

/* ── Icons ── */
const CheckCircleIcon = () => (
  <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
  </svg>
);

/* ── Severity → Badge variant ── */
function severityVariant(sev) {
  const map = { critical: 'danger', high: 'danger', medium: 'warning', low: 'info' };
  return map[sev] || 'neutral';
}

/* ── Type → Badge variant ── */
function typeVariant(type) {
  const map = { defacement: 'danger', downtime: 'warning', ssl_expiry: 'warning', ssl_warning: 'info' };
  return map[type] || 'neutral';
}

export const Incidents = () => {
  const [incidents, setIncidents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [filters, setFilters] = useState({ type: '', severity: '', page: 1 });
  const [pagination, setPagination] = useState(null);

  const fetchIncidents = async () => {
    try {
      setLoading(true);
      const data = await api.incidents.list({
        page: filters.page,
        limit: 20,
        ...(filters.type && { type: filters.type }),
        ...(filters.severity && { severity: filters.severity })
      });
      setIncidents(data.incidents || []);
      setPagination(data.pagination);
    } catch {
      console.error('Failed to load incidents');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { fetchIncidents(); }, [filters]);

  return (
    <div className="space-y-6">
      {/* ── Page header ── */}
      <PageHeader
        title="Incident Log"
        subtitle="Comprehensive history of all automated alerts across monitored domains."
      />

      {/* ── Filters ── */}
      <div className="flex flex-wrap gap-4 items-end animate-slide-down">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="filter-type" className="text-[0.8125rem] font-medium text-text-secondary">Type</label>
          <select
            id="filter-type"
            className="form-select"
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
          <label htmlFor="filter-severity" className="text-[0.8125rem] font-medium text-text-secondary">Severity</label>
          <select
            id="filter-severity"
            className="form-select"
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
      </div>

      {/* ── Table ── */}
      <Card className="overflow-hidden animate-slide-up stagger-2">
        {loading ? (
          <CardBody className="py-12 text-center">
            <div className="w-5 h-5 border-2 border-brand-500/30 border-t-brand-500
                            rounded-full animate-[spin_0.6s_linear_infinite] mx-auto" />
            <p className="text-text-secondary text-sm mt-3">Loading incidents...</p>
          </CardBody>
        ) : incidents.length === 0 ? (
          <CardBody>
            <EmptyState
              icon={<CheckCircleIcon />}
              title="No incidents found"
              description="No incidents match the selected filters."
            />
          </CardBody>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse">
              <thead>
                <tr>
                  {['Timestamp', 'Domain', 'Type', 'Severity', 'Details'].map(h => (
                    <th key={h} className="text-left px-5 py-3 text-text-tertiary font-medium text-xs uppercase tracking-wider border-b border-border-default bg-surface-0">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {incidents.map((inc, i) => (
                  <tr key={inc.id} className="table-row-enter transition-colors duration-[var(--duration-fast)] hover:bg-surface-2/50" style={{ animationDelay: `${i * 40}ms` }}>
                    <td className="px-5 py-3.5 border-b border-white/[0.03] text-[0.8125rem] text-text-secondary whitespace-nowrap">
                      {new Date(inc.created_at).toLocaleString()}
                    </td>
                    <td className="px-5 py-3.5 border-b border-white/[0.03] text-[0.8125rem]">
                      <Link
                        to={`/domains/${inc.domain.id}`}
                        className="font-medium text-text-primary hover:text-brand-400 transition-colors no-underline"
                      >
                        {inc.domain.url}
                      </Link>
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
                    <td className="px-5 py-3.5 border-b border-white/[0.03] text-[0.8125rem] text-text-secondary truncate max-w-[220px]">
                      {inc.type === 'defacement' && `Variance: ${inc.details.variance?.toFixed(1)}%`}
                      {inc.type === 'downtime' && `Status: ${inc.details.status_code || 'Timeout'}`}
                      {inc.type.includes('ssl') && inc.details.message}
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
