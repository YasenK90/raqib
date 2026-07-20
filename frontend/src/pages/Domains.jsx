import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../lib/api';
import { Card, CardBody } from '../components/ui/Card';
import { Badge } from '../components/ui/Badge';
import { Button, IconButton } from '../components/ui/Button';
import { PageHeader } from '../components/ui/PageHeader';
import { EmptyState } from '../components/ui/EmptyState';
import { StatusDot } from '../components/ui/StatusDot';

/* ── Icons ── */
const PlusIcon = () => (
  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 4v16m8-8H4" />
  </svg>
);

const GlobeIcon = () => (
  <svg className="w-7 h-7" fill="none" stroke="currentColor" viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" d="M21 12a9 9 0 01-9 9m9-9a9 9 0 00-9-9m9 9H3m9 9a9 9 0 01-9-9m9 9c1.657 0 3-4.03 3-9s-1.343-9-3-9m0 18c-1.657 0-3-4.03-3-9s1.343-9 3-9m-9 9a9 9 0 019-9" />
  </svg>
);

const TrashIcon = () => (
  <svg className="w-[15px] h-[15px]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
  </svg>
);

const CloseIcon = () => (
  <svg className="w-[18px] h-[18px]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" />
  </svg>
);

/* ── Status → Badge mapping ── */
function statusBadge(status) {
  const map = {
    healthy:     { label: 'Online',      variant: 'success' },
    down:        { label: 'Offline',     variant: 'danger' },
    defaced:     { label: 'Defaced',     variant: 'danger' },
    ssl_warning: { label: 'SSL Warning', variant: 'warning' },
    pending:     { label: 'Pending',     variant: 'neutral' },
  };
  return map[status] || map.pending;
}

/* ── Row hover accent color ── */
function statusAccent(status) {
  const map = {
    healthy: 'hover:border-l-success/50',
    down: 'hover:border-l-danger/50',
    defaced: 'hover:border-l-danger/50',
    ssl_warning: 'hover:border-l-warning/50',
  };
  return map[status] || '';
}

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
    } catch {
      alert('Failed to delete domain');
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Domains"
        subtitle="Manage the websites you are monitoring."
      >
        <div className="flex items-center gap-3">
          {!loading && domains.length > 0 && (
            <Badge variant="brand">{domains.length} domain{domains.length !== 1 ? 's' : ''}</Badge>
          )}
          <Button onClick={() => setIsAddOpen(true)}>
            <PlusIcon />
            Add Domain
          </Button>
        </div>
      </PageHeader>

      {/* ── Domain table ── */}
      <Card className="overflow-hidden animate-slide-up stagger-2">
        {loading ? (
          <CardBody className="py-12 text-center">
            <div className="w-5 h-5 border-2 border-brand-500/30 border-t-brand-500
                            rounded-full animate-[spin_0.6s_linear_infinite] mx-auto" />
            <p className="text-text-secondary text-sm mt-3">Loading domains...</p>
          </CardBody>
        ) : domains.length === 0 ? (
          <CardBody>
            <EmptyState
              icon={<GlobeIcon />}
              title="No domains monitored yet"
              description="Start monitoring your clients' websites for defacement, downtime, and SSL expiry."
            >
              <Button onClick={() => setIsAddOpen(true)}>Add your first domain</Button>
            </EmptyState>
          </CardBody>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse">
              <thead>
                <tr>
                  <th className="text-left px-5 py-3 text-text-tertiary font-medium text-xs uppercase tracking-wider border-b border-border-default bg-surface-0">URL</th>
                  <th className="text-left px-5 py-3 text-text-tertiary font-medium text-xs uppercase tracking-wider border-b border-border-default bg-surface-0">Client</th>
                  <th className="text-left px-5 py-3 text-text-tertiary font-medium text-xs uppercase tracking-wider border-b border-border-default bg-surface-0">Status</th>
                  <th className="text-left px-5 py-3 text-text-tertiary font-medium text-xs uppercase tracking-wider border-b border-border-default bg-surface-0">Last Checked</th>
                  <th className="text-right px-5 py-3 text-text-tertiary font-medium text-xs uppercase tracking-wider border-b border-border-default bg-surface-0">Actions</th>
                </tr>
              </thead>
              <tbody>
                {domains.map((domain, i) => {
                  const { label, variant } = statusBadge(domain.last_status);
                  return (
                    <tr key={domain.id}
                        className={`table-row-enter border-l-2 border-l-transparent transition-all duration-[var(--duration-fast)] hover:bg-surface-2/50 ${statusAccent(domain.last_status)}`}
                        style={{ animationDelay: `${i * 40}ms` }}>
                      <td className="px-5 py-3.5 border-b border-white/[0.03] text-[0.8125rem]">
                        <div className="flex items-center gap-2.5 font-medium text-text-primary">
                          <StatusDot status={domain.last_status} />
                          {domain.url}
                          {!domain.is_active && (
                            <Badge variant="neutral">Paused</Badge>
                          )}
                        </div>
                      </td>
                      <td className="px-5 py-3.5 border-b border-white/[0.03] text-[0.8125rem] text-text-secondary">
                        {domain.client?.name || 'Unknown'}
                      </td>
                      <td className="px-5 py-3.5 border-b border-white/[0.03] text-[0.8125rem]">
                        <Badge variant={variant} dot>{label}</Badge>
                      </td>
                      <td className="px-5 py-3.5 border-b border-white/[0.03] text-[0.8125rem] text-text-secondary whitespace-nowrap">
                        {domain.last_checked_at ? new Date(domain.last_checked_at).toLocaleString() : 'Never'}
                      </td>
                      <td className="px-5 py-3.5 border-b border-white/[0.03] text-right">
                        <div className="flex items-center justify-end gap-2">
                          <Link to={`/domains/${domain.id}`} className="no-underline">
                            <Button variant="secondary" size="sm">View</Button>
                          </Link>
                          <IconButton variant="ghost" onClick={() => handleDelete(domain.id)} aria-label="Delete domain" className="hover:!bg-danger-muted hover:!text-danger">
                            <TrashIcon />
                          </IconButton>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* ── Add Domain Modal ── */}
      {isAddOpen && (
        <div className="fixed inset-0 bg-black/70 backdrop-blur-[8px] flex items-center justify-center z-[100] p-4 animate-fade-in" onClick={() => setIsAddOpen(false)}>
          <div className="bg-surface-0 border border-border-default rounded-[var(--radius-lg)] w-full max-w-[480px] max-h-[90vh] overflow-y-auto shadow-[var(--shadow-elevated),0_0_60px_rgba(0,0,0,0.5)] animate-scale-in" onClick={e => e.stopPropagation()}>
            <div className="px-5 py-4 border-b border-border-default flex justify-between items-center">
              <h2 className="font-display text-lg font-semibold">Add Domain</h2>
              <IconButton onClick={() => setIsAddOpen(false)} aria-label="Close dialog">
                <CloseIcon />
              </IconButton>
            </div>
            <form onSubmit={handleAddDomain}>
              <div className="px-5 py-4 space-y-4">
                {addError && (
                  <div role="alert" className="px-3.5 py-2.5 rounded-[var(--radius-sm)] bg-danger-muted border border-danger/20 text-danger text-[0.8125rem] animate-slide-down">
                    {addError}
                  </div>
                )}
                <div className="flex flex-col gap-1.5 animate-slide-up stagger-1">
                  <label htmlFor="add-domain-client" className="text-[0.8125rem] font-medium text-text-secondary">Client</label>
                  {clients.length > 0 ? (
                    <select
                      id="add-domain-client"
                      className="form-select"
                      value={newClientId}
                      onChange={e => setNewClientId(e.target.value)}
                      required
                    >
                      {clients.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                    </select>
                  ) : (
                    <div className="px-3.5 py-2.5 rounded-[var(--radius-sm)] bg-warning-muted border border-warning/20 text-warning text-[0.8125rem]">
                      You must <Link to="/clients" className="font-bold underline">add a client</Link> before adding domains.
                    </div>
                  )}
                </div>
                <div className="flex flex-col gap-1.5 animate-slide-up stagger-2">
                  <label htmlFor="add-domain-url" className="text-[0.8125rem] font-medium text-text-secondary">Website URL</label>
                  <input
                    type="url"
                    id="add-domain-url"
                    className="form-input"
                    placeholder="https://example.com"
                    value={newUrl}
                    onChange={e => setNewUrl(e.target.value)}
                    required
                  />
                </div>
              </div>
              <div className="px-5 py-4 border-t border-border-default flex justify-end gap-3">
                <Button variant="secondary" type="button" onClick={() => setIsAddOpen(false)}>Cancel</Button>
                <Button type="submit" disabled={clients.length === 0}>Add Domain</Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
