import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Plus, Trash2, Globe } from 'lucide-react';
import { api } from '../lib/api';
import { PageHeader } from '@/components/ui/page-header';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { StatusDot } from '@/components/ui/status-dot';
import { DataTable } from '@/components/ui/data-table';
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { toast } from 'sonner';

// DOSSIER REGISTER (CLAUDE.md v2.2 Phase 5). Logic preserved verbatim from
// Domains.jsx.legacy (api.domains.list/create/delete + api.clients.list).

function statusBadge(status) {
  const map = {
    healthy:     { label: 'Online',      variant: 'success' },
    down:        { label: 'Offline',     variant: 'down' },
    defaced:     { label: 'Defaced',     variant: 'down' },
    ssl_warning: { label: 'SSL Warning', variant: 'warning' },
    pending:     { label: 'Pending',     variant: 'pending' },
  };
  return map[status] || map.pending;
}

export const Domains = () => {
  const [domains, setDomains] = useState([]);
  const [clients, setClients] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [newUrl, setNewUrl] = useState('');
  const [newClientId, setNewClientId] = useState('');
  const [addError, setAddError] = useState('');

  const fetchData = async () => {
    try {
      setLoading(true);
      setError(null);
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
      setError('Failed to load domains.');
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
      toast.success('Domain enrolled', { description: newUrl });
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
      toast.success('Domain deleted');
    } catch {
      toast.error('Failed to delete domain');
    }
  };

  const columns = [
    {
      key: 'url',
      header: 'URL',
      render: (domain) => (
        <div className="flex items-center gap-2.5 font-medium text-foreground">
          <StatusDot status={domain.last_status || 'unknown'} />
          <span className="font-mono text-[0.8rem]">{domain.url}</span>
          {!domain.is_active && <Badge variant="pending">Paused</Badge>}
        </div>
      ),
    },
    {
      key: 'client',
      header: 'Client',
      render: (domain) => (
        <span className="text-muted-foreground">{domain.client?.name || 'Unknown'}</span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (domain) => {
        const { label, variant } = statusBadge(domain.last_status);
        return <Badge variant={variant}>{label}</Badge>;
      },
    },
    {
      key: 'last_checked_at',
      header: 'Last checked',
      render: (domain) => (
        <span className="whitespace-nowrap font-mono text-[0.8rem] text-muted-foreground">
          {domain.last_checked_at ? new Date(domain.last_checked_at).toLocaleString() : 'Never'}
        </span>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      className: 'text-right',
      render: (domain) => (
        <div className="flex items-center justify-end gap-2">
          <Link to={`/domains/${domain.id}`} className="no-underline">
            <Button variant="secondary" size="sm">View</Button>
          </Link>
          <Button
            variant="ghost"
            size="icon"
            onClick={() => handleDelete(domain.id)}
            aria-label="Delete domain"
            className="hover:text-destructive"
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" />
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        kicker="Fleet"
        title="Domains"
        sub="Manage the websites you are monitoring."
        action={
          <div className="flex items-center gap-3">
            {!loading && domains.length > 0 && (
              <Badge variant="secondary">
                {domains.length} domain{domains.length !== 1 ? 's' : ''}
              </Badge>
            )}
            <Button onClick={() => setIsAddOpen(true)}>
              <Plus aria-hidden="true" />
              Add domain
            </Button>
          </div>
        }
      />

      <DataTable
        columns={columns}
        rows={domains}
        loading={loading}
        error={error}
        rowKey="id"
        emptyState={{
          icon: Globe,
          title: 'No domains monitored yet',
          message: "Start monitoring your clients' websites",
          actionLabel: 'Add your first domain',
          onAction: () => setIsAddOpen(true),
        }}
      />

      {/* Add Domain dialog */}
      <Dialog open={isAddOpen} onOpenChange={setIsAddOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Add domain</DialogTitle>
            <DialogDescription>
              Enroll a website for defacement, uptime, and SSL surveillance.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleAddDomain} className="space-y-4">
            {addError && (
              <Alert variant="destructive">
                <AlertTitle>Error</AlertTitle>
                <AlertDescription>{addError}</AlertDescription>
              </Alert>
            )}
            <div className="space-y-2">
              <Label htmlFor="add-domain-client">Client</Label>
              {clients.length > 0 ? (
                <Select value={newClientId} onValueChange={setNewClientId} required>
                  <SelectTrigger id="add-domain-client">
                    <SelectValue placeholder="Select a client" />
                  </SelectTrigger>
                  <SelectContent>
                    {clients.map((c) => (
                      <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : (
                <Alert variant="warning">
                  <AlertDescription>
                    You must <Link to="/clients" className="font-medium text-foreground underline">add a client</Link> before adding domains.
                  </AlertDescription>
                </Alert>
              )}
            </div>
            <div className="space-y-2">
              <Label htmlFor="add-domain-url">Website URL</Label>
              <Input
                type="url"
                id="add-domain-url"
                placeholder="https://example.com"
                value={newUrl}
                onChange={(e) => setNewUrl(e.target.value)}
                required
              />
            </div>
            <DialogFooter>
              <Button variant="secondary" type="button" onClick={() => setIsAddOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={clients.length === 0}>
                Add domain
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
};
