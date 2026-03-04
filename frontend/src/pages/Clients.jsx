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

    useEffect(() => {
        fetchClients();
    }, []);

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
        <div className="space-y-6">
            <div className="flex justify-between items-center">
                <div>
                    <h1 className="text-2xl font-bold mb-1">Clients</h1>
                    <p className="text-text-muted">Manage your clients and their contact information.</p>
                </div>
                <button className="btn btn-primary" onClick={() => setIsAddOpen(true)}>
                    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 4v16m8-8H4" /></svg>
                    Add Client
                </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {loading ? (
                    <div className="col-span-full p-8 text-center text-text-muted">Loading clients...</div>
                ) : clients.length === 0 ? (
                    <div className="col-span-full glass-panel p-12 text-center flex flex-col items-center justify-center">
                        <div className="w-16 h-16 rounded-full bg-surface-hover mx-auto flex items-center justify-center mb-4">
                            <svg className="w-8 h-8 text-text-muted" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z" /></svg>
                        </div>
                        <h3 className="text-lg font-medium mb-2">No clients added</h3>
                        <p className="text-text-muted max-w-sm mb-6">Add your first client to start assigning domains and generating reports.</p>
                        <button className="btn btn-primary" onClick={() => setIsAddOpen(true)}>Add Client</button>
                    </div>
                ) : (
                    clients.map(client => (
                        <div key={client.id} className="glass-card relative group flex flex-col h-full">
                            <div className="absolute top-4 right-4 opacity-0 group-hover:opacity-100 transition-opacity">
                                <button onClick={() => handleDelete(client.id)} className="p-1.5 bg-danger/10 text-danger hover:bg-danger/20 rounded shadow-sm">
                                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" /></svg>
                                </button>
                            </div>

                            <h3 className="text-lg font-bold mb-1 pr-8">{client.name}</h3>
                            <div className="inline-flex items-center gap-1 text-xs px-2 py-1 rounded-md bg-accent-secondary/10 text-accent-secondary w-fit mb-4 font-semibold">
                                {client.domain_count} domain{client.domain_count !== 1 ? 's' : ''}
                            </div>

                            <div className="space-y-2 text-sm text-text-muted flex-grow">
                                {client.contact_email && (
                                    <div className="flex items-center gap-2">
                                        <svg className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" /></svg>
                                        <span className="truncate">{client.contact_email}</span>
                                    </div>
                                )}
                                {client.contact_phone && (
                                    <div className="flex items-center gap-2">
                                        <svg className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M3 5a2 2 0 012-2h3.28a1 1 0 01.948.684l1.498 4.493a1 1 0 01-.502 1.21l-2.257 1.13a11.042 11.042 0 005.516 5.516l1.13-2.257a1 1 0 011.21-.502l4.493 1.498a1 1 0 01.684.949V19a2 2 0 01-2 2h-1C9.716 21 3 14.284 3 6V5z" /></svg>
                                        <span className="truncate">{client.contact_phone}</span>
                                    </div>
                                )}
                                {client.notes && (
                                    <div className="mt-4 pt-4 border-t border-surface-border italic pr-2">
                                        "{client.notes}"
                                    </div>
                                )}
                            </div>
                        </div>
                    ))
                )}
            </div>

            {isAddOpen && (
                <div className="modal-overlay" onClick={() => setIsAddOpen(false)}>
                    <div className="modal-content" onClick={e => e.stopPropagation()}>
                        <div className="modal-header">
                            <h2 className="text-xl font-bold m-0">Add Client</h2>
                            <button onClick={() => setIsAddOpen(false)} className="text-text-muted hover:text-white">✕</button>
                        </div>
                        <form onSubmit={handleSubmit}>
                            <div className="modal-body space-y-4">
                                {error && <div className="p-3 bg-danger/10 text-danger text-sm rounded border border-danger/20">{error}</div>}

                                <div className="form-group">
                                    <label className="form-label">Client / Company Name</label>
                                    <input type="text" className="form-input" value={formData.name} onChange={e => setFormData({ ...formData, name: e.target.value })} required />
                                </div>

                                <div className="grid grid-cols-2 gap-4">
                                    <div className="form-group">
                                        <label className="form-label">Contact Email (Optional)</label>
                                        <input type="email" className="form-input" value={formData.contact_email} onChange={e => setFormData({ ...formData, contact_email: e.target.value })} />
                                    </div>
                                    <div className="form-group">
                                        <label className="form-label">Phone (Optional)</label>
                                        <input type="text" className="form-input" value={formData.contact_phone} onChange={e => setFormData({ ...formData, contact_phone: e.target.value })} />
                                    </div>
                                </div>

                                <div className="form-group">
                                    <label className="form-label">Notes (Optional)</label>
                                    <textarea className="form-input min-h-[100px]" value={formData.notes} onChange={e => setFormData({ ...formData, notes: e.target.value })} placeholder="Internal notes about this client..." />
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
