import React, { useEffect, useState } from 'react';
import { api } from '../lib/api';

export const Clients = () => {
    const [clients, setClients] = useState([]);
    const [loading, setLoading] = useState(true);
    const [isAddOpen, setIsAddOpen] = useState(false);
    const [formData, setFormData] = useState({ name: '', contact_email: '', contact_phone: '', notes: '' });
    const [error, setError] = useState('');

    const fetchClients = async () => {
        try {
            setLoading(true);
            const data = await api.clients.list();
            setClients(data.clients || []);
        } catch (err) {
            console.error(err);
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => { fetchClients(); }, []);

    const handleSubmit = async (e) => {
        e.preventDefault();
        setError('');
        try {
            await api.clients.create(formData);
            setIsAddOpen(false);
            setFormData({ name: '', contact_email: '', contact_phone: '', notes: '' });
            fetchClients();
        } catch (err) {
            setError(err.message || 'Failed to add client');
        }
    };

    const handleDelete = async (id) => {
        if (!window.confirm('Delete this client? This will delete all their monitored domains and incident history too.')) return;
        try {
            await api.clients.delete(id);
            setClients(clients.filter(c => c.id !== id));
        } catch (err) {
            alert('Failed to delete client');
        }
    };

    return (
        <div className="space-y-6 animate-fade-in">
            <div className="flex justify-between items-center">
                <div className="page-header" style={{ marginBottom: 0 }}>
                    <h1>Clients</h1>
                    <p>Manage your clients and their contact information.</p>
                </div>
                <button id="add-client-btn" className="btn btn-primary" onClick={() => setIsAddOpen(true)}>
                    <svg style={{ width: '16px', height: '16px' }} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 4v16m8-8H4" />
                    </svg>
                    Add Client
                </button>
            </div>

            <div className="grid grid-cols-1 md-grid-cols-2 lg-grid-cols-3 gap-6">
                {loading ? (
                    <div className="col-span-full p-8 text-center text-secondary">Loading clients...</div>
                ) : clients.length === 0 ? (
                    <div className="col-span-full">
                        <div className="glass-panel">
                            <div className="empty-state">
                                <div className="empty-icon">
                                    <svg style={{ width: '24px', height: '24px' }} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z" />
                                    </svg>
                                </div>
                                <h3>No clients added</h3>
                                <p>Add your first client to start assigning domains and generating reports.</p>
                                <button className="btn btn-primary" onClick={() => setIsAddOpen(true)}>Add Client</button>
                            </div>
                        </div>
                    </div>
                ) : (
                    clients.map((client, i) => (
                        <div key={client.id} className={`glass-card relative animate-slide-up stagger-${Math.min(i + 1, 5)}`} style={{ display: 'flex', flexDirection: 'column' }}>
                            {/* Delete button */}
                            <button
                                onClick={() => handleDelete(client.id)}
                                className="btn-icon danger"
                                style={{ position: 'absolute', top: '0.75rem', right: '0.75rem', opacity: 0, transition: 'opacity 0.15s' }}
                                onMouseOver={e => e.currentTarget.style.opacity = 1}
                                onMouseOut={e => e.currentTarget.style.opacity = 0}
                            >
                                <svg style={{ width: '14px', height: '14px' }} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                                </svg>
                            </button>

                            <h3 className="font-bold mb-1" style={{ paddingRight: '2rem' }}>{client.name}</h3>
                            <span className="badge badge-cyan mb-4 w-fit">
                                {client.domain_count} domain{client.domain_count !== 1 ? 's' : ''}
                            </span>

                            <div className="space-y-2 text-sm text-secondary" style={{ flex: 1 }}>
                                {client.contact_email && (
                                    <div className="flex items-center gap-2">
                                        <svg style={{ width: '14px', height: '14px', flexShrink: 0 }} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
                                        </svg>
                                        <span className="truncate">{client.contact_email}</span>
                                    </div>
                                )}
                                {client.contact_phone && (
                                    <div className="flex items-center gap-2">
                                        <svg style={{ width: '14px', height: '14px', flexShrink: 0 }} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M3 5a2 2 0 012-2h3.28a1 1 0 01.948.684l1.498 4.493a1 1 0 01-.502 1.21l-2.257 1.13a11.042 11.042 0 005.516 5.516l1.13-2.257a1 1 0 011.21-.502l4.493 1.498a1 1 0 01.684.949V19a2 2 0 01-2 2h-1C9.716 21 3 14.284 3 6V5z" />
                                        </svg>
                                        <span className="truncate">{client.contact_phone}</span>
                                    </div>
                                )}
                                {client.notes && (
                                    <div className="border-t mt-4" style={{ paddingTop: '0.75rem' }}>
                                        <p className="italic text-tertiary">"{client.notes}"</p>
                                    </div>
                                )}
                            </div>
                        </div>
                    ))
                )}
            </div>

            {/* Add Client Modal */}
            {isAddOpen && (
                <div className="modal-overlay" onClick={() => setIsAddOpen(false)}>
                    <div className="modal-content" onClick={e => e.stopPropagation()}>
                        <div className="modal-header">
                            <h2>Add Client</h2>
                            <button className="btn-icon" onClick={() => setIsAddOpen(false)}>
                                <svg style={{ width: '18px', height: '18px' }} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" />
                                </svg>
                            </button>
                        </div>
                        <form onSubmit={handleSubmit}>
                            <div className="modal-body space-y-4">
                                {error && <div className="alert alert-danger">{error}</div>}
                                <div className="form-group">
                                    <label className="form-label">Client / Company Name</label>
                                    <input type="text" className="form-input" value={formData.name} onChange={e => setFormData({ ...formData, name: e.target.value })} required />
                                </div>
                                <div className="grid grid-cols-2 gap-4">
                                    <div className="form-group">
                                        <label className="form-label">Contact Email</label>
                                        <input type="email" className="form-input" placeholder="Optional" value={formData.contact_email} onChange={e => setFormData({ ...formData, contact_email: e.target.value })} />
                                    </div>
                                    <div className="form-group">
                                        <label className="form-label">Phone</label>
                                        <input type="text" className="form-input" placeholder="Optional" value={formData.contact_phone} onChange={e => setFormData({ ...formData, contact_phone: e.target.value })} />
                                    </div>
                                </div>
                                <div className="form-group">
                                    <label className="form-label">Notes</label>
                                    <textarea className="form-input" value={formData.notes} onChange={e => setFormData({ ...formData, notes: e.target.value })} placeholder="Internal notes about this client..." />
                                </div>
                            </div>
                            <div className="modal-footer">
                                <button type="button" onClick={() => setIsAddOpen(false)} className="btn btn-secondary">Cancel</button>
                                <button type="submit" className="btn btn-primary">Save Client</button>
                            </div>
                        </form>
                    </div>
                </div>
            )}
        </div>
    );
};
