import React, { useEffect, useState } from 'react';
import { useAuth } from '../../contexts/AuthContext';
import { api } from '../../lib/api';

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

    const severityBadge = (sev) => {
        const cls = {
            critical: 'badge-danger',
            high: 'badge-danger',
            medium: 'badge-warning',
            low: 'badge-neutral'
        }[sev] || 'badge-neutral';
        return <span className={`badge ${cls}`}>{sev}</span>;
    };

    if (!isAdmin) {
        return <div className="glass-panel text-center p-8"><p className="text-danger font-bold">Access Denied</p></div>;
    }

    return (
        <div className="space-y-6 animate-fade-in">
            <div className="page-header">
                <div className="flex items-center gap-3">
                    <h1>All Incidents</h1>
                    <span className="badge badge-accent" style={{ fontSize: '0.625rem', padding: '0.15rem 0.5rem' }}>ADMIN</span>
                </div>
                <p>System-wide incident log across all agencies and domains.</p>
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
                        <h3>No incidents found</h3>
                        <p>No incidents match the selected filters.</p>
                    </div>
                ) : (
                    <div className="table-container">
                        <table>
                            <thead>
                                <tr>
                                    <th>Timestamp</th>
                                    <th>Agency</th>
                                    <th>Domain</th>
                                    <th>Type</th>
                                    <th>Severity</th>
                                    <th>Details</th>
                                </tr>
                            </thead>
                            <tbody>
                                {incidents.map(inc => (
                                    <tr key={inc.id}>
                                        <td className="text-secondary whitespace-nowrap text-sm">
                                            {new Date(inc.created_at).toLocaleString()}
                                        </td>
                                        <td className="text-sm">{inc.agency_name}</td>
                                        <td className="font-medium text-sm">{inc.domain_url}</td>
                                        <td className="capitalize text-sm">{inc.type.replace('_', ' ')}</td>
                                        <td>{severityBadge(inc.severity)}</td>
                                        <td className="text-secondary truncate text-sm" style={{ maxWidth: '180px' }}>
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
