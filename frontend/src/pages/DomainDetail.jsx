import React, { useEffect, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { api } from '../lib/api';

const Badge = ({ children, type }) => {
    const bg = {
        danger: 'bg-danger/10 text-danger border-danger/20',
        warning: 'bg-warning/10 text-warning border-warning/20',
        success: 'bg-success/10 text-success border-success/20',
        neutral: 'bg-surface text-text-muted border-surface-border',
    }[type] || 'bg-surface text-text-muted border-surface-border';

    return <span className={`text-xs px-2 py-0.5 rounded border ${bg}`}>{children}</span>;
};

export const DomainDetail = () => {
    const { id } = useParams();
    const [domain, setDomain] = useState(null);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        const fetchDomain = async () => {
            try {
                const data = await api.domains.get(id);
                setDomain(data.domain);
            } catch (err) {
                console.error(err);
            } finally {
                setLoading(false);
            }
        };
        fetchDomain();
    }, [id]);

    if (loading) return <div className="p-8 text-center text-text-muted">Loading domain details...</div>;
    if (!domain) return <div className="p-8 text-center text-danger">Domain not found.</div>;

    return (
        <div className="space-y-6">
            <div className="flex items-start justify-between">
                <div>
                    <Link to="/domains" className="text-sm text-accent-secondary hover:text-white mb-2 inline-flex items-center gap-1">
                        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 19l-7-7 7-7" /></svg>
                        Back to Domains
                    </Link>
                    <div className="flex items-center gap-3">
                        <h1 className="text-2xl font-bold">{domain.url}</h1>
                        <Badge type={domain.is_active ? 'success' : 'neutral'}>
                            {domain.is_active ? 'Active' : 'Paused'}
                        </Badge>
                    </div>
                    <p className="text-text-muted mt-1">Client: {domain.client?.name}</p>
                </div>

                <div className="flex gap-2">
                    <button className="btn btn-secondary text-sm">
                        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14" /></svg>
                        Visit Site
                    </button>
                </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                <div className="md:col-span-2 space-y-6">
                    <div className="glass-panel">
                        <h2 className="text-lg font-bold mb-4">Incident History</h2>
                        {domain.incidents?.length > 0 ? (
                            <div className="relative border-l-2 border-surface-border ml-3 space-y-6">
                                {domain.incidents.map((incident, i) => (
                                    <div key={incident.id} className="relative pl-6">
                                        <div className={`absolute -left-[9px] top-1 w-4 h-4 rounded-full border-2 border-bg-dark ${incident.severity === 'critical' || incident.severity === 'high' ? 'bg-danger' :
                                                incident.severity === 'medium' ? 'bg-warning' : 'bg-accent-secondary'
                                            }`} />
                                        <div className="mb-1 flex items-center gap-2">
                                            <span className="font-semibold capitalize text-sm">{incident.type.replace('_', ' ')}</span>
                                            <span className="text-xs text-text-muted">{new Date(incident.created_at).toLocaleString()}</span>
                                        </div>
                                        <div className="text-sm text-text-muted mb-2">
                                            {incident.type === 'defacement' && `Visual variance: ${incident.details.variance?.toFixed(1)}%`}
                                            {incident.type === 'downtime' && `Status code: ${incident.details.status_code || 'Timeout'}`}
                                            {incident.type.includes('ssl') && incident.details.message}
                                        </div>
                                        {incident.screenshot_url && (
                                            <a href={incident.screenshot_url} target="_blank" rel="noreferrer" className="block max-w-sm rounded overflow-hidden border border-surface-border hover:opacity-80 transition-opacity">
                                                <img src={incident.screenshot_url} alt="Incident screenshot" className="w-full h-auto" />
                                            </a>
                                        )}
                                    </div>
                                ))}
                            </div>
                        ) : (
                            <p className="text-sm text-text-muted">No incidents recorded yet.</p>
                        )}
                    </div>
                </div>

                <div className="space-y-6">
                    <div className="glass-panel">
                        <h3 className="font-semibold mb-4 border-b border-surface-border pb-2">Status Overview</h3>
                        <div className="space-y-4 text-sm">
                            <div className="flex justify-between">
                                <span className="text-text-muted">Current Status</span>
                                <span className="font-medium capitalize">{domain.last_status}</span>
                            </div>
                            <div className="flex justify-between">
                                <span className="text-text-muted">Check Interval</span>
                                <span className="font-medium">{domain.check_interval / 60} minutes</span>
                            </div>
                            <div className="flex justify-between">
                                <span className="text-text-muted">Last Checked</span>
                                <span className="font-medium">{domain.last_checked_at ? new Date(domain.last_checked_at).toLocaleTimeString() : 'Never'}</span>
                            </div>
                            <div className="flex justify-between">
                                <span className="text-text-muted">Consecutive Failures</span>
                                <span className="font-medium">{domain.consecutive_failures}</span>
                            </div>
                        </div>
                    </div>

                    <div className="glass-panel">
                        <h3 className="font-semibold mb-4 border-b border-surface-border pb-2">SSL Certificate</h3>
                        {domain.ssl_expiry_at ? (
                            <div className="space-y-2 text-sm">
                                <div className="flex justify-between">
                                    <span className="text-text-muted">Expires On</span>
                                    <span className="font-medium">{new Date(domain.ssl_expiry_at).toLocaleDateString()}</span>
                                </div>
                                <div className="flex justify-between">
                                    <span className="text-text-muted">Days Remaining</span>
                                    <span className="font-medium">
                                        {Math.max(0, Math.floor((new Date(domain.ssl_expiry_at) - Date.now()) / (1000 * 60 * 60 * 24)))} days
                                    </span>
                                </div>
                            </div>
                        ) : (
                            <p className="text-sm text-text-muted">No SSL data available yet.</p>
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
};
