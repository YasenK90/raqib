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

    useEffect(() => {
        fetchIncidents();
    }, [filters]);

    const severityBadge = (sav) => {
        const cls = {
            critical: 'badge-danger',
            high: 'badge-danger',
            medium: 'badge-warning',
            low: 'badge-neutral'
        }[sav] || 'badge-neutral';
        return <span className={`badge ${cls}`}>{sav}</span>;
    };

    return (
        <div className="space-y-6">
            <div>
                <h1 className="text-2xl font-bold mb-1">Incident Log</h1>
                <p className="text-text-muted">Comprehensive history of all automated alerts across monitored domains.</p>
            </div>

            <div className="glass-panel p-4 flex flex-wrap gap-4 items-end">
                <div className="form-group mb-0">
                    <label className="form-label">Type</label>
                    <select
                        className="form-input py-1.5"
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

                <div className="form-group mb-0">
                    <label className="form-label">Severity</label>
                    <select
                        className="form-input py-1.5"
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

                <div className="ml-auto text-sm text-text-muted">
                    Showing {incidents.length} of {pagination?.total || 0} incidents
                </div>
            </div>

            <div className="glass-panel p-0 overflow-hidden">
                {loading ? (
                    <div className="p-8 text-center text-text-muted">Loading incidents...</div>
                ) : incidents.length === 0 ? (
                    <div className="p-12 text-center text-text-muted">
                        <p>No incidents found matching these filters.</p>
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
                            <tbody className="text-sm">
                                {incidents.map(inc => (
                                    <tr key={inc.id}>
                                        <td className="text-text-muted whitespace-nowrap">
                                            {new Date(inc.created_at).toLocaleString()}
                                        </td>
                                        <td className="font-medium">
                                            <Link to={`/domains/${inc.domain.id}`} className="hover:underline text-white">
                                                {inc.domain.url}
                                            </Link>
                                        </td>
                                        <td className="capitalize">{inc.type.replace('_', ' ')}</td>
                                        <td>{severityBadge(inc.severity)}</td>
                                        <td className="text-text-muted max-w-xs truncate">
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

            {pagination && pagination.totalPages > 1 && (
                <div className="flex justify-center gap-2">
                    <button
                        className="btn btn-secondary text-sm px-3 py-1"
                        disabled={pagination.page <= 1}
                        onClick={() => setFilters(f => ({ ...f, page: f.page - 1 }))}
                    >
                        Previous
                    </button>
                    <span className="flex items-center text-sm text-text-muted px-2">
                        Page {pagination.page} of {pagination.totalPages}
                    </span>
                    <button
                        className="btn btn-secondary text-sm px-3 py-1"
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
