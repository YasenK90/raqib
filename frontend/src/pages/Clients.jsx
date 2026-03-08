import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../lib/api';
import { Card, CardBody } from '../components/ui/Card';
import { Badge } from '../components/ui/Badge';
import { Button, IconButton } from '../components/ui/Button';

/* ── Icons ── */
const PlusIcon = () => (
  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 4v16m8-8H4" />
  </svg>
);

const UsersIcon = () => (
  <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z" />
  </svg>
);

const TrashIcon = () => (
  <svg className="w-[14px] h-[14px]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
  </svg>
);

const MailIcon = () => (
  <svg className="w-3.5 h-3.5 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
  </svg>
);

const PhoneIcon = () => (
  <svg className="w-3.5 h-3.5 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M3 5a2 2 0 012-2h3.28a1 1 0 01.948.684l1.498 4.493a1 1 0 01-.502 1.21l-2.257 1.13a11.042 11.042 0 005.516 5.516l1.13-2.257a1 1 0 011.21-.502l4.493 1.498a1 1 0 01.684.949V19a2 2 0 01-2 2h-1C9.716 21 3 14.284 3 6V5z" />
  </svg>
);

const CloseIcon = () => (
  <svg className="w-[18px] h-[18px]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" />
  </svg>
);

/* ── Shared input class ── */
const inputClass =
  "bg-surface-0 border border-border-default rounded-[var(--radius-sm)] px-3 py-2 text-sm text-text-primary outline-none transition-all duration-[var(--duration-fast)] focus:border-border-focus focus:bg-surface-1 focus:shadow-[0_0_0_3px_rgba(99,102,241,0.15)] w-full placeholder:text-text-tertiary";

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
      {/* ── Page header ── */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-[1.75rem] font-bold tracking-tight">Clients</h1>
          <p className="text-text-secondary text-sm mt-1">Manage your clients and their contact information.</p>
        </div>
        <Button onClick={() => setIsAddOpen(true)}>
          <PlusIcon />
          Add Client
        </Button>
      </div>

      {/* ── Client grid ── */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        {loading ? (
          <div className="col-span-full py-12 text-center text-text-secondary">Loading clients...</div>
        ) : clients.length === 0 ? (
          <div className="col-span-full">
            <Card>
              <CardBody className="py-12 flex flex-col items-center text-center">
                <div className="w-14 h-14 rounded-[var(--radius-lg)] bg-surface-2 flex items-center justify-center mb-4 text-text-tertiary">
                  <UsersIcon />
                </div>
                <h3 className="font-display text-base font-semibold mb-1">No clients added</h3>
                <p className="text-text-tertiary text-[0.8125rem] max-w-xs mb-5">
                  Add your first client to start assigning domains and generating reports.
                </p>
                <Button onClick={() => setIsAddOpen(true)}>Add Client</Button>
              </CardBody>
            </Card>
          </div>
        ) : (
          clients.map((client, i) => (
            <Card
              key={client.id}
              hover
              className={`relative flex flex-col group animate-slide-up stagger-${Math.min(i + 1, 5)}`}
            >
              <CardBody className="flex flex-col flex-1">
                {/* Delete button — visible on hover */}
                <IconButton
                  variant="ghost"
                  onClick={() => handleDelete(client.id)}
                  className="absolute top-3 right-3 opacity-0 group-hover:opacity-100 transition-opacity hover:!bg-danger-muted hover:!text-danger"
                >
                  <TrashIcon />
                </IconButton>

                <h3 className="font-display text-base font-semibold mb-1.5 pr-8">{client.name}</h3>
                <Badge variant="info" className="w-fit mb-4">
                  {client.domain_count} domain{client.domain_count !== 1 ? 's' : ''}
                </Badge>

                <div className="space-y-2 text-[0.8125rem] text-text-secondary flex-1">
                  {client.contact_email && (
                    <div className="flex items-center gap-2">
                      <MailIcon />
                      <span className="truncate">{client.contact_email}</span>
                    </div>
                  )}
                  {client.contact_phone && (
                    <div className="flex items-center gap-2">
                      <PhoneIcon />
                      <span className="truncate">{client.contact_phone}</span>
                    </div>
                  )}
                  {client.notes && (
                    <div className="border-t border-border-default mt-4 pt-3">
                      <p className="italic text-text-tertiary">"{client.notes}"</p>
                    </div>
                  )}
                </div>
              </CardBody>
            </Card>
          ))
        )}
      </div>

      {/* ── Add Client Modal ── */}
      {isAddOpen && (
        <div className="fixed inset-0 bg-black/70 backdrop-blur-[8px] flex items-center justify-center z-[100] p-4 animate-fade-in" onClick={() => setIsAddOpen(false)}>
          <div className="bg-surface-0 border border-border-default rounded-[var(--radius-lg)] w-full max-w-[480px] max-h-[90vh] overflow-y-auto shadow-[var(--shadow-elevated),0_0_60px_rgba(0,0,0,0.5)] animate-scale-in" onClick={e => e.stopPropagation()}>
            <div className="px-5 py-4 border-b border-border-default flex justify-between items-center">
              <h2>Add Client</h2>
              <IconButton onClick={() => setIsAddOpen(false)}>
                <CloseIcon />
              </IconButton>
            </div>
            <form onSubmit={handleSubmit}>
              <div className="px-5 py-4 space-y-4">
                {error && (
                  <div className="px-3.5 py-2.5 rounded-[var(--radius-sm)] bg-danger-muted border border-danger/20 text-danger text-[0.8125rem]">
                    {error}
                  </div>
                )}
                <div className="flex flex-col gap-1.5">
                  <label className="text-[0.8125rem] font-medium text-text-secondary">Client / Company Name</label>
                  <input type="text" className={inputClass} value={formData.name} onChange={e => setFormData({ ...formData, name: e.target.value })} required />
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div className="flex flex-col gap-1.5">
                    <label className="text-[0.8125rem] font-medium text-text-secondary">Contact Email</label>
                    <input type="email" className={inputClass} placeholder="Optional" value={formData.contact_email} onChange={e => setFormData({ ...formData, contact_email: e.target.value })} />
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <label className="text-[0.8125rem] font-medium text-text-secondary">Phone</label>
                    <input type="text" className={inputClass} placeholder="Optional" value={formData.contact_phone} onChange={e => setFormData({ ...formData, contact_phone: e.target.value })} />
                  </div>
                </div>
                <div className="flex flex-col gap-1.5">
                  <label className="text-[0.8125rem] font-medium text-text-secondary">Notes</label>
                  <textarea className={`${inputClass} resize-y min-h-[80px]`} value={formData.notes} onChange={e => setFormData({ ...formData, notes: e.target.value })} placeholder="Internal notes about this client..." />
                </div>
              </div>
              <div className="px-5 py-4 border-t border-border-default flex justify-end gap-3">
                <Button variant="secondary" type="button" onClick={() => setIsAddOpen(false)}>Cancel</Button>
                <Button type="submit">Save Client</Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
