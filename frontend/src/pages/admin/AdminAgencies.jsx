import React, { useEffect, useState } from 'react';
import { useAuth } from '../../contexts/AuthContext';
import { api } from '../../lib/api';

const StatusBadge = ({ status }) => {
    const colors = {
        active: 'badge-success',
        trialing: 'badge-warning',
        past_due: 'badge-danger',
        canceled: 'badge-neutral',
    };
    return <span className={`badge ${colors[status] || 'badge-neutral'}`}>{status}</span>;
};

export const AdminAgencies = () => {
    const { isAdmin } = useAuth();
    const [agencies, setAgencies] = useState([]);
    const [loading, setLoading] = useState(true);
    const [editingId, setEditingId] = useState(null);
    const [editData, setEditData] = useState({});
    const [saving, setSaving] = useState(false);

    const fetchAgencies = async () => {
        try {
            setLoading(true);
            const data = await api.admin.agencies.list();
            setAgencies(data.agencies || []);
        } catch (err) {
            console.error(err);
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => { fetchAgencies(); }, []);

    const startEditing = (agency) => {
        setEditingId(agency.id);
        setEditData({
            plan_tier: agency.plan_tier,
            max_domains: agency.max_domains,
            subscription_status: agency.subscription_status,
        });
    };

    const handleSave = async (id) => {
        setSaving(true);
        try {
            await api.admin.agencies.update(id, editData);
            setEditingId(null);
            fetchAgencies();
        } catch (err) {
            alert('Failed to update agency: ' + err.message);
        } finally {
            setSaving(false);
        }
    };

    if (!isAdmin) {
        return (
            <div className="glass-panel text-center p-8">
                <p className="text-danger font-bold">Access Denied</p>
            </div>
        );
    }

    return (
        <div className="space-y-6 animate-fade-in">
            <div className="page-header">
                <div className="flex items-center gap-3">
                    <h1>All Agencies</h1>
                    <span className="badge badge-accent" style={{ fontSize: '0.625rem', padding: '0.15rem 0.5rem' }}>ADMIN</span>
                </div>
                <p>Manage all registered agencies on the platform.</p>
            </div>

            <div className="glass-panel p-0 overflow-hidden">
                {loading ? (
                    <div className="p-8 text-center text-secondary">Loading agencies...</div>
                ) : agencies.length === 0 ? (
                    <div className="empty-state">
                        <h3>No agencies registered</h3>
                        <p>No agencies have signed up yet.</p>
                    </div>
                ) : (
                    <div className="table-container">
                        <table>
                            <thead>
                                <tr>
                                    <th>Agency</th>
                                    <th>Email</th>
                                    <th>Plan</th>
                                    <th>Domains</th>
                                    <th>Status</th>
                                    <th>Registered</th>
                                    <th className="text-right">Actions</th>
                                </tr>
                            </thead>
                            <tbody>
                                {agencies.map(agency => (
                                    <tr key={agency.id}>
                                        <td className="font-medium">{agency.name}</td>
                                        <td className="text-secondary text-sm">{agency.email}</td>
                                        <td>
                                            {editingId === agency.id ? (
                                                <select
                                                    className="form-input"
                                                    style={{ padding: '0.25rem 0.5rem', fontSize: '0.75rem', width: 'auto' }}
                                                    value={editData.plan_tier}
                                                    onChange={e => setEditData({ ...editData, plan_tier: e.target.value })}
                                                >
                                                    <option value="starter">Starter</option>
                                                    <option value="professional">Professional</option>
                                                    <option value="enterprise">Enterprise</option>
                                                </select>
                                            ) : (
                                                <span className="badge badge-neutral capitalize">{agency.plan_tier}</span>
                                            )}
                                        </td>
                                        <td>
                                            {editingId === agency.id ? (
                                                <input
                                                    type="number"
                                                    className="form-input"
                                                    style={{ padding: '0.25rem 0.5rem', fontSize: '0.75rem', width: '70px' }}
                                                    value={editData.max_domains}
                                                    onChange={e => setEditData({ ...editData, max_domains: parseInt(e.target.value) })}
                                                    min={1}
                                                />
                                            ) : (
                                                <span>{agency.domain_count} / {agency.max_domains}</span>
                                            )}
                                        </td>
                                        <td>
                                            {editingId === agency.id ? (
                                                <select
                                                    className="form-input"
                                                    style={{ padding: '0.25rem 0.5rem', fontSize: '0.75rem', width: 'auto' }}
                                                    value={editData.subscription_status}
                                                    onChange={e => setEditData({ ...editData, subscription_status: e.target.value })}
                                                >
                                                    <option value="trialing">Trialing</option>
                                                    <option value="active">Active</option>
                                                    <option value="past_due">Past Due</option>
                                                    <option value="canceled">Canceled</option>
                                                </select>
                                            ) : (
                                                <StatusBadge status={agency.subscription_status} />
                                            )}
                                        </td>
                                        <td className="text-secondary text-sm whitespace-nowrap">
                                            {new Date(agency.created_at).toLocaleDateString()}
                                        </td>
                                        <td className="text-right">
                                            {editingId === agency.id ? (
                                                <div className="flex items-center justify-end gap-2">
                                                    <button
                                                        onClick={() => handleSave(agency.id)}
                                                        disabled={saving}
                                                        className="btn btn-primary"
                                                        style={{ padding: '0.25rem 0.75rem', fontSize: '0.75rem' }}
                                                    >
                                                        {saving ? 'Saving...' : 'Save'}
                                                    </button>
                                                    <button
                                                        onClick={() => setEditingId(null)}
                                                        className="btn btn-secondary"
                                                        style={{ padding: '0.25rem 0.75rem', fontSize: '0.75rem' }}
                                                    >
                                                        Cancel
                                                    </button>
                                                </div>
                                            ) : (
                                                <button
                                                    onClick={() => startEditing(agency)}
                                                    className="btn btn-secondary"
                                                    style={{ padding: '0.25rem 0.75rem', fontSize: '0.75rem' }}
                                                >
                                                    Edit
                                                </button>
                                            )}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </div>
        </div>
    );
};
