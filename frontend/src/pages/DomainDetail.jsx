import React, { useEffect, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { api } from '../lib/api';

const Badge = ({ children, type }) => {
    const cls = {
        danger: 'badge-danger',
        warning: 'badge-warning',
        success: 'badge-success',
        neutral: 'badge-neutral',
    }[type] || 'badge-neutral';
    return <span className={`badge ${cls}`}>{children}</span>;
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

    if (loading) return (
        <div className="p-8 text-center text-secondary animate-pulse">Loading domain details...</div>
    );

    if (!domain) return (
        <div className="p-8 text-center text-danger">Domain not found.</div>
    );

    const timelineDotColor = (severity) => {
        if (severity === 'critical' || severity === 'high') return 'var(--danger)';
        if (severity === 'medium') return 'var(--warning)';
        return 'var(--cyan)';
    };

    return (
        <div className="space-y-6 animate-fade-in">
            <div className="flex items-start justify-between">
                <div>
                    <Link to="/domains" className="flex items-center gap-1 text-sm text-accent mb-3" style={{ textDecoration: 'none' }}>
                        <svg style={{ width: '14px', height: '14px' }} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 19l-7-7 7-7" />
                        </svg>
                        Back to Domains
                    </Link>
                    <div className="flex items-center gap-3">
                        <h1>{domain.url}</h1>
                        <Badge type={domain.is_active ? 'success' : 'neutral'}>
                            {domain.is_active ? 'Active' : 'Paused'}
                        </Badge>
                    </div>
                    <p className="text-secondary mt-1">Client: {domain.client?.name}</p>
                </div>

                <a href={domain.url} target="_blank" rel="noreferrer" className="btn btn-secondary" style={{ textDecoration: 'none' }}>
                    <svg style={{ width: '14px', height: '14px' }} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14" />
                    </svg>
                    Visit Site
                </a>
            </div>

            <div className="grid grid-cols-1 lg-grid-cols-3 gap-6">
                {/* Incident Timeline - 2/3 width */}
                <div className="lg-col-span-2">
                    <div className="glass-panel">
                        <h2 className="mb-4">Incident History</h2>
                        {domain.incidents?.length > 0 ? (
                            <div className="relative border-l-2" style={{ marginLeft: '0.75rem' }}>
                                <div className="space-y-6">
                                    {domain.incidents.map((incident) => (
                                        <div key={incident.id} className="relative" style={{ paddingLeft: '1.5rem' }}>
                                            <div
                                                className="absolute"
                                                style={{
                                                    left: '-8px',
                                                    top: '4px',
                                                    width: '14px',
                                                    height: '14px',
                                                    borderRadius: '50%',
                                                    border: '2px solid var(--bg-dark)',
                                                    background: timelineDotColor(incident.severity),
                                                    boxShadow: `0 0 8px ${timelineDotColor(incident.severity)}`,
                                                }}
                                            />
                                            <div className="flex items-center gap-2 mb-1">
                                                <span className="font-semibold capitalize text-sm">{incident.type.replace('_', ' ')}</span>
                                                <span className="text-xs text-tertiary">{new Date(incident.created_at).toLocaleString()}</span>
                                            </div>
                                            <div className="text-sm text-secondary mb-2">
                                                {incident.type === 'defacement' && `Visual variance: ${incident.details.variance?.toFixed(1)}%`}
                                                {incident.type === 'downtime' && `Status code: ${incident.details.status_code || 'Timeout'}`}
                                                {incident.type.includes('ssl') && incident.details.message}
                                            </div>
                                            {incident.screenshot_url && (
                                                <a href={incident.screenshot_url} target="_blank" rel="noreferrer" className="block rounded overflow-hidden" style={{ maxWidth: '320px', border: '1px solid var(--border)', transition: 'opacity 0.2s' }}>
                                                    <img src={incident.screenshot_url} alt="Incident screenshot" style={{ width: '100%', height: 'auto', display: 'block' }} />
                                                </a>
                                            )}
                                        </div>
                                    ))}
                                </div>
                            </div>
                        ) : (
                            <p className="text-sm text-secondary">No incidents recorded yet.</p>
                        )}
                    </div>
                </div>

                {/* Status Sidebar - 1/3 width */}
                <div className="space-y-6">
                    <div className="glass-panel animate-slide-up stagger-1">
                        <h3 className="font-semibold mb-4 pb-2 border-b">Status Overview</h3>
                        <div className="space-y-4">
                            <div className="flex justify-between text-sm">
                                <span className="text-secondary">Current Status</span>
                                <span className="font-medium capitalize">{domain.last_status}</span>
                            </div>
                            <div className="flex justify-between text-sm">
                                <span className="text-secondary">Check Interval</span>
                                <span className="font-medium">{domain.check_interval / 60} minutes</span>
                            </div>
                            <div className="flex justify-between text-sm">
                                <span className="text-secondary">Last Checked</span>
                                <span className="font-medium">{domain.last_checked_at ? new Date(domain.last_checked_at).toLocaleTimeString() : 'Never'}</span>
                            </div>
                            <div className="flex justify-between text-sm">
                                <span className="text-secondary">Consecutive Failures</span>
                                <span className="font-medium">{domain.consecutive_failures}</span>
                            </div>
                        </div>
                    </div>

                    <div className="glass-panel animate-slide-up stagger-2">
                        <h3 className="font-semibold mb-4 pb-2 border-b">SSL Certificate</h3>
                        {domain.ssl_expiry_at ? (
                            <div className="space-y-3">
                                <div className="flex justify-between text-sm">
                                    <span className="text-secondary">Expires On</span>
                                    <span className="font-medium">{new Date(domain.ssl_expiry_at).toLocaleDateString()}</span>
                                </div>
                                <div className="flex justify-between text-sm">
                                    <span className="text-secondary">Days Remaining</span>
                                    <span className="font-medium">
                                        {Math.max(0, Math.floor((new Date(domain.ssl_expiry_at) - Date.now()) / (1000 * 60 * 60 * 24)))} days
                                    </span>
                                </div>
                            </div>
                        ) : (
                            <p className="text-sm text-secondary">No SSL data available yet.</p>
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
};
