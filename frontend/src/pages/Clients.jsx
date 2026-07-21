import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Plus, Trash2, Mail, Phone, Users } from 'lucide-react';
import { api } from '../lib/api';
import { PageHeader } from '@/components/ui/page-header';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DossierGrid, DossierCell } from '@/components/ui/dossier-grid';
import { EmptyState } from '@/components/ui/empty-state';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { toast } from 'sonner';

// DOSSIER REGISTER (CLAUDE.md v2.2 Phase 5). Logic preserved verbatim from
// Clients.jsx.legacy (api.clients.list/create/delete).

export const Clients = () => {
  const [clients, setClients] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [formData, setFormData] = useState({ name: '', contact_email: '', contact_phone: '', notes: '' });
  const [formError, setFormError] = useState('');

  const fetchClients = async () => {
    try {
      setLoading(true);
      setError(null);
      const data = await api.clients.list();
      setClients(data.clients || []);
    } catch (err) {
      console.error(err);
      setError('Failed to load clients.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { fetchClients(); }, []);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setFormError('');
    try {
      await api.clients.create(formData);
      setIsAddOpen(false);
      setFormData({ name: '', contact_email: '', contact_phone: '', notes: '' });
      toast.success('Client added', { description: formData.name });
      fetchClients();
    } catch (err) {
      setFormError(err.message || 'Failed to add client');
    }
  };

  const handleDelete = async (id) => {
    if (!window.confirm('Delete this client? This will delete all their monitored domains and incident history too.')) return;
    try {
      await api.clients.delete(id);
      setClients(clients.filter(c => c.id !== id));
      toast.success('Client deleted');
    } catch {
      toast.error('Failed to delete client');
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        kicker="Clients"
        title="Clients"
        sub="Manage your clients and their contact information."
        action={
          <Button onClick={() => setIsAddOpen(true)}>
            <Plus aria-hidden="true" />
            Add client
          </Button>
        }
      />

      {error && (
        <Alert variant="destructive">
          <AlertTitle>Fetch failed</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      {loading ? (
        <DossierGrid cols="sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <DossierCell key={i}>
              <Skeleton className="h-5 w-32" />
              <Skeleton className="mt-3 h-4 w-20" />
              <Skeleton className="mt-3 h-4 w-full" />
            </DossierCell>
          ))}
        </DossierGrid>
      ) : clients.length === 0 ? (
        <EmptyState
          icon={Users}
          title="No clients added"
          message="Add your first client to start assigning domains"
          actionLabel="Add client"
          onAction={() => setIsAddOpen(true)}
        />
      ) : (
        <DossierGrid cols="sm:grid-cols-2 lg:grid-cols-3">
          {clients.map((client) => (
            <DossierCell key={client.id} className="group relative space-y-3">
              <Button
                variant="ghost"
                size="icon"
                onClick={() => handleDelete(client.id)}
                aria-label="Delete client"
                className="absolute right-3 top-3 opacity-0 transition-opacity hover:text-destructive group-hover:opacity-100"
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" />
              </Button>

              <h3 className="pr-8 font-sans text-base font-medium text-foreground">{client.name}</h3>
              <Badge variant="info" className="w-fit">
                {client.domain_count} domain{client.domain_count !== 1 ? 's' : ''}
              </Badge>

              <div className="space-y-2 text-sm text-muted-foreground">
                {client.contact_email && (
                  <div className="flex items-center gap-2">
                    <Mail className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span className="truncate font-mono text-[0.8rem]">{client.contact_email}</span>
                  </div>
                )}
                {client.contact_phone && (
                  <div className="flex items-center gap-2">
                    <Phone className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span className="truncate font-mono text-[0.8rem]">{client.contact_phone}</span>
                  </div>
                )}
                {client.notes && (
                  <div className="mt-3 border-t border-border pt-3">
                    <p className="font-display text-sm italic text-muted-foreground">
                      "{client.notes}"
                    </p>
                  </div>
                )}
              </div>
            </DossierCell>
          ))}
        </DossierGrid>
      )}

      {/* Add Client dialog */}
      <Dialog open={isAddOpen} onOpenChange={setIsAddOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Add client</DialogTitle>
            <DialogDescription>
              Register a client to assign domains and generate reports.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSubmit} className="space-y-4">
            {formError && (
              <Alert variant="destructive">
                <AlertTitle>Error</AlertTitle>
                <AlertDescription>{formError}</AlertDescription>
              </Alert>
            )}
            <div className="space-y-2">
              <Label htmlFor="client-name">Client / company name</Label>
              <Input
                id="client-name"
                className="font-sans"
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                required
              />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="client-email">Contact email</Label>
                <Input
                  type="email"
                  id="client-email"
                  className="font-sans"
                  placeholder="Optional"
                  value={formData.contact_email}
                  onChange={(e) => setFormData({ ...formData, contact_email: e.target.value })}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="client-phone">Phone</Label>
                <Input
                  id="client-phone"
                  placeholder="Optional"
                  value={formData.contact_phone}
                  onChange={(e) => setFormData({ ...formData, contact_phone: e.target.value })}
                />
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="client-notes">Notes</Label>
              <Textarea
                id="client-notes"
                value={formData.notes}
                onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
                placeholder="Internal notes about this client…"
              />
            </div>
            <DialogFooter>
              <Button variant="secondary" type="button" onClick={() => setIsAddOpen(false)}>
                Cancel
              </Button>
              <Button type="submit">Save client</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
};
