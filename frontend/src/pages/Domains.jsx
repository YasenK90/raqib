import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../lib/api';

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

export const Domains = () => {
    const [domains, setDomains] = useState([]);
    const [clients, setClients] = useState([]);
    const [loading, setLoading] = useState(true);
    const [isAddOpen, setIsAddOpen] = useState(false);
    const [newUrl, setNewUrl] = useState('');
    const [newClientId, setNewClientId] = useState('');
    const [addError, setAddError] = useState('');

    const fetchData = async () => {
        try {
            setLoading(true);
            const [domainsData, clientsData] = await Promise.all([
                api.domains.list(),
                api.clients.list()
            ]);
            setDomains(domainsData.domains || []);
            setClients(clientsData.clients || []);
            if (clientsData.clients?.length > 0) {
                setNewClientId(clientsData.clients[0].id);
            }
        } catch (err) {
            console.error('Failed to load domains', err);
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => { fetchData(); }, []);

    const handleAddDomain = async (e) => {
        e.preventDefault();
        setAddError('');
        try {
            await api.domains.create({ url: newUrl, client_id: newClientId });
            setIsAddOpen(false);
            setNewUrl('');
            fetchData();
        } catch (err) {
            setAddError(err.message || 'Failed to add domain');
        }
    };

    const handleDelete = async (id) => {
        if (!window.confirm('Are you sure you want to delete this domain?')) return;
        try {
            await api.domains.delete(id);
            setDomains(domains.filter(d => d.id !== id));
        } catch (err) {
            alert('Failed to delete domain');
        }
    };

    return (
        <div className="space-y-6 animate-fade-in">
            <div className="flex justify-between items-center">
                <div className="page-header" style={{ marginBottom: 0 }}>
                    <h1>Domains</h1>
                    <p>Manage the websites you are monitoring.</p>
                </div>
                <button id="add-domain-btn" className="btn btn-primary" onClick={() => setIsAddOpen(true)}>
                    <svg style={{ width: '16px', height: '16px' }} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 4v16m8-8H4" />
                    </svg>
                    Add Domain
                </button>
            </div>

            <div className="glass-panel p-0 overflow-hidden">
                {loading ? (
                    <div className="p-8 text-center text-secondary">Loading domains...</div>
                ) : domains.length === 0 ? (
                    <div className="empty-state">
                        <div className="empty-icon">
                            <svg style={{ width: '24px', height: '24px' }} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M21 12a9 9 0 01-9 9m9-9a9 9 0 00-9-9m9 9H3m9 9a9 9 0 01-9-9m9 9c1.657 0 3-4.03 3-9s-1.343-9-3-9m0 18c-1.657 0-3-4.03-3-9s1.343-9 3-9m-9 9a9 9 0 019-9" />
                            </svg>
                        </div>
                        <h3>No domains monitored yet</h3>
                        <p>Start monitoring your clients' websites for defacement, downtime, and SSL expiry.</p>
                        <button className="btn btn-primary" onClick={() => setIsAddOpen(true)}>Add your first domain</button>
                    </div>
                ) : (
                    <div className="table-container">
                        <table>
                            <thead>
                                <tr>
                                    <th>URL</th>
                                    <th>Client</th>
                                    <th>Status</th>
                                    <th>Last Checked</th>
                                    <th className="text-right">Actions</th>
                                </tr>
                            </thead>
                            <tbody>
                                {domains.map(domain => (
                                    <tr key={domain.id}>
                                        <td>
                                            <div className="flex items-center gap-2 font-medium">
                                                {domain.url}
                                                {!domain.is_active && (
                                                    <span className="badge badge-neutral" style={{ fontSize: '0.625rem' }}>Paused</span>
                                                )}
                                            </div>
                                        </td>
                                        <td className="text-secondary">{domain.client?.name || 'Unknown'}</td>
                                        <td><StatusBadge status={domain.last_status} /></td>
                                        <td className="text-secondary text-sm whitespace-nowrap">
                                            {domain.last_checked_at ? new Date(domain.last_checked_at).toLocaleString() : 'Never'}
                                        </td>
                                        <td className="text-right">
                                            <div className="flex items-center justify-end gap-2">
                                                <Link to={`/domains/${domain.id}`} className="btn btn-secondary" style={{ padding: '0.25rem 0.75rem', fontSize: '0.75rem' }}>View</Link>
                                                <button onClick={() => handleDelete(domain.id)} className="btn-icon danger">
                                                    <svg style={{ width: '15px', height: '15px' }} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                                                    </svg>
                                                </button>
                                            </div>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </div>

            {/* Add Domain Modal */}
            {isAddOpen && (
                <div className="modal-overlay" onClick={() => setIsAddOpen(false)}>
                    <div className="modal-content" onClick={e => e.stopPropagation()}>
                        <div className="modal-header">
                            <h2>Add Domain</h2>
                            <button className="btn-icon" onClick={() => setIsAddOpen(false)}>
                                <svg style={{ width: '18px', height: '18px' }} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" />
                                </svg>
                            </button>
                        </div>
                        <form onSubmit={handleAddDomain}>
                            <div className="modal-body space-y-4">
                                {addError && <div className="alert alert-danger">{addError}</div>}
                                <div className="form-group">
                                    <label className="form-label">Client</label>
                                    {clients.length > 0 ? (
                                        <select className="form-input" value={newClientId} onChange={e => setNewClientId(e.target.value)} required>
                                            {clients.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                                        </select>
                                    ) : (
                                        <div className="alert alert-warning">
                                            You must <Link to="/clients" className="font-bold" style={{ textDecoration: 'underline' }}>add a client</Link> before adding domains.
                                        </div>
                                    )}
                                </div>
                                <div className="form-group">
                                    <label className="form-label">Website URL</label>
                                    <input type="url" className="form-input" placeholder="https://example.com" value={newUrl} onChange={e => setNewUrl(e.target.value)} required />
                                </div>
                            </div>
                            <div className="modal-footer">
                                <button type="button" onClick={() => setIsAddOpen(false)} className="btn btn-secondary">Cancel</button>
                                <button type="submit" className="btn btn-primary" disabled={clients.length === 0}>Add Domain</button>
                            </div>
                        </form>
                    </div>
                </div>
            )}
        </div>
    );
};
