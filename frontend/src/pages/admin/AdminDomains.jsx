import React, { useEffect, useState } from 'react';
import { useAuth } from '../../contexts/AuthContext';
import { api } from '../../lib/api';

const StatusBadge = ({ status }) => {
    const map = {
        healthy: { label: 'Online', cls: 'badge-success' },
        down: { label: 'Offline', cls: 'badge-danger' },
        defaced: { label: 'Defaced', cls: 'badge-danger' },
        ssl_warning: { label: 'SSL Warning', cls: 'badge-warning' },
        pending: { label: 'Pending', cls: 'badge-neutral' },
    };
    const config = map[status] || map.pending;
    return (
        <span className={`badge ${config.cls}`}>
            <span className={`status-dot status-${status}`} />
            {config.label}
        </span>
    );
};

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
        return <div className="glass-panel text-center p-8"><p className="text-danger font-bold">Access Denied</p></div>;
    }

    return (
        <div className="space-y-6 animate-fade-in">
            <div className="page-header">
                <div className="flex items-center gap-3">
                    <h1>All Domains</h1>
                    <span className="badge badge-accent" style={{ fontSize: '0.625rem', padding: '0.15rem 0.5rem' }}>ADMIN</span>
                </div>
                <p>Every domain monitored on the platform across all agencies.</p>
            </div>

            {/* Filters */}
            <div className="glass-panel p-4 flex flex-wrap gap-4 items-end">
                <div className="form-group" style={{ marginBottom: 0 }}>
                    <label className="form-label">Status Filter</label>
                    <select
                        className="form-input"
                        style={{ padding: '0.375rem 2rem 0.375rem 0.75rem' }}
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
                <div className="ml-auto text-sm text-secondary">
                    Showing {domains.length} of {pagination?.total || 0} domains
                </div>
            </div>

            {/* Table */}
            <div className="glass-panel p-0 overflow-hidden">
                {loading ? (
                    <div className="p-8 text-center text-secondary">Loading domains...</div>
                ) : domains.length === 0 ? (
                    <div className="empty-state">
                        <h3>No domains found</h3>
                        <p>No domains match the selected filters.</p>
                    </div>
                ) : (
                    <div className="table-container">
                        <table>
                            <thead>
                                <tr>
                                    <th>URL</th>
                                    <th>Agency</th>
                                    <th>Status</th>
                                    <th>Active</th>
                                    <th>Failures</th>
                                    <th>Last Checked</th>
                                </tr>
                            </thead>
                            <tbody>
                                {domains.map(domain => (
                                    <tr key={domain.id}>
                                        <td className="font-medium">{domain.url}</td>
                                        <td className="text-secondary text-sm">{domain.agency_name}</td>
                                        <td><StatusBadge status={domain.last_status} /></td>
                                        <td>
                                            {domain.is_active
                                                ? <span className="badge badge-success">Yes</span>
                                                : <span className="badge badge-neutral">Paused</span>
                                            }
                                        </td>
                                        <td className={domain.consecutive_failures > 0 ? 'text-danger font-bold' : 'text-secondary'}>
                                            {domain.consecutive_failures}
                                        </td>
                                        <td className="text-secondary text-sm whitespace-nowrap">
                                            {domain.last_checked_at ? new Date(domain.last_checked_at).toLocaleString() : 'Never'}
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
