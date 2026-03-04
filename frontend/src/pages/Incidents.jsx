import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../lib/api';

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
        } catch (err) {
            console.error(err);
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => { fetchIncidents(); }, [filters]);

    const severityBadge = (sev) => {
        const cls = {
            critical: 'badge-danger',
            high: 'badge-danger',
            medium: 'badge-warning',
            low: 'badge-neutral'
        }[sev] || 'badge-neutral';
        return <span className={`badge ${cls}`}>{sev}</span>;
    };

    return (
        <div className="space-y-6 animate-fade-in">
            <div className="page-header">
                <h1>Incident Log</h1>
                <p>Comprehensive history of all automated alerts across monitored domains.</p>
            </div>

            {/* Filters */}
            <div className="glass-panel p-4 flex flex-wrap gap-4 items-end">
                <div className="form-group" style={{ marginBottom: 0 }}>
                    <label className="form-label">Type</label>
                    <select
                        className="form-input"
                        style={{ padding: '0.375rem 2rem 0.375rem 0.75rem' }}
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
                <div className="form-group" style={{ marginBottom: 0 }}>
                    <label className="form-label">Severity</label>
                    <select
                        className="form-input"
                        style={{ padding: '0.375rem 2rem 0.375rem 0.75rem' }}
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
                <div className="ml-auto text-sm text-secondary">
                    Showing {incidents.length} of {pagination?.total || 0} incidents
                </div>
            </div>

            {/* Table */}
            <div className="glass-panel p-0 overflow-hidden">
                {loading ? (
                    <div className="p-8 text-center text-secondary">Loading incidents...</div>
                ) : incidents.length === 0 ? (
                    <div className="empty-state">
                        <div className="empty-icon">
                            <svg style={{ width: '24px', height: '24px' }} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
                            </svg>
                        </div>
                        <h3>No incidents found</h3>
                        <p>No incidents match the selected filters.</p>
                    </div>
                ) : (
                    <div className="table-container">
                        <table>
                            <thead>
                                <tr>
                                    <th>Timestamp</th>
                                    <th>Domain</th>
                                    <th>Type</th>
                                    <th>Severity</th>
                                    <th>Details</th>
                                </tr>
                            </thead>
                            <tbody>
                                {incidents.map(inc => (
                                    <tr key={inc.id}>
                                        <td className="text-secondary whitespace-nowrap">
                                            {new Date(inc.created_at).toLocaleString()}
                                        </td>
                                        <td className="font-medium">
                                            <Link to={`/domains/${inc.domain.id}`} style={{ color: 'var(--text-primary)', textDecoration: 'none' }}>
                                                {inc.domain.url}
                                            </Link>
                                        </td>
                                        <td className="capitalize">{inc.type.replace('_', ' ')}</td>
                                        <td>{severityBadge(inc.severity)}</td>
                                        <td className="text-secondary truncate" style={{ maxWidth: '220px' }}>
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
            </div>

            {/* Pagination */}
            {pagination && pagination.totalPages > 1 && (
                <div className="flex justify-center items-center gap-3">
                    <button
                        className="btn btn-secondary"
                        style={{ padding: '0.375rem 0.75rem', fontSize: '0.8125rem' }}
                        disabled={pagination.page <= 1}
                        onClick={() => setFilters(f => ({ ...f, page: f.page - 1 }))}
                    >
                        Previous
                    </button>
                    <span className="text-sm text-secondary">
                        Page {pagination.page} of {pagination.totalPages}
                    </span>
                    <button
                        className="btn btn-secondary"
                        style={{ padding: '0.375rem 0.75rem', fontSize: '0.8125rem' }}
                        disabled={pagination.page >= pagination.totalPages}
                        onClick={() => setFilters(f => ({ ...f, page: f.page + 1 }))}
                    >
                        Next
                    </button>
                </div>
            )}
        </div>
    );
};
