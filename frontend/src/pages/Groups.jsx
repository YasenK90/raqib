import React, { useEffect, useState } from 'react';
import { Plus, Trash2, Mail, Phone, FolderTree } from 'lucide-react';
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

// DOSSIER REGISTER (CLAUDE.md v2.2 Phase 5). Logic preserved from
// Groups.jsx (formerly Clients.jsx) — api.groups.list/create/delete.

export const Groups = () => {
  const [groups, setGroups] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [formData, setFormData] = useState({ name: '', contact_email: '', contact_phone: '', notes: '' });
  const [formError, setFormError] = useState('');

  const fetchGroups = async () => {
    try {
      setLoading(true);
      setError(null);
      const data = await api.groups.list();
      setGroups(data.groups || []);
    } catch (err) {
      console.error(err);
      setError('Failed to load groups.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { fetchGroups(); }, []);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setFormError('');
    try {
      await api.groups.create(formData);
      setIsAddOpen(false);
      setFormData({ name: '', contact_email: '', contact_phone: '', notes: '' });
      toast.success('Group added', { description: formData.name });
      fetchGroups();
    } catch (err) {
      setFormError(err.message || 'Failed to add group');
    }
  };

  const handleDelete = async (id) => {
    if (!window.confirm('Delete this group? Its domains stay monitored and become ungrouped.')) return;
    try {
      await api.groups.delete(id);
      setGroups(groups.filter(g => g.id !== id));
      toast.success('Group deleted');
    } catch {
      toast.error('Failed to delete group');
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        kicker="Groups"
        title="Groups"
        sub="Organize domains by client, department, or environment. Entirely optional."
        action={
          <Button onClick={() => setIsAddOpen(true)}>
            <Plus aria-hidden="true" />
            Add group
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
      ) : groups.length === 0 ? (
        <EmptyState
          icon={FolderTree}
          title="No groups yet"
          message="Groups are optional — add one to organize domains by client, department, or environment"
          actionLabel="Add group"
          onAction={() => setIsAddOpen(true)}
        />
      ) : (
        <DossierGrid cols="sm:grid-cols-2 lg:grid-cols-3">
          {groups.map((group) => (
            <DossierCell key={group.id} className="group relative space-y-3">
              <Button
                variant="ghost"
                size="icon"
                onClick={() => handleDelete(group.id)}
                aria-label="Delete group"
                className="absolute right-3 top-3 opacity-0 transition-opacity hover:text-destructive group-hover:opacity-100"
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" />
              </Button>

              <h3 className="pr-8 font-sans text-base font-medium text-foreground">{group.name}</h3>
              <Badge variant="info" className="w-fit">
                {group.domain_count} domain{group.domain_count !== 1 ? 's' : ''}
              </Badge>

              <div className="space-y-2 text-sm text-muted-foreground">
                {group.contact_email && (
                  <div className="flex items-center gap-2">
                    <Mail className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span className="truncate font-mono text-[0.8rem]">{group.contact_email}</span>
                  </div>
                )}
                {group.contact_phone && (
                  <div className="flex items-center gap-2">
                    <Phone className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span className="truncate font-mono text-[0.8rem]">{group.contact_phone}</span>
                  </div>
                )}
                {group.notes && (
                  <div className="mt-3 border-t border-border pt-3">
                    <p className="font-display text-sm italic text-muted-foreground">
                      "{group.notes}"
                    </p>
                  </div>
                )}
              </div>
            </DossierCell>
          ))}
        </DossierGrid>
      )}

      {/* Add Group dialog */}
      <Dialog open={isAddOpen} onOpenChange={setIsAddOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Add group</DialogTitle>
            <DialogDescription>
              Name a group to organize related domains. Contact details are optional.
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
              <Label htmlFor="group-name">Group name</Label>
              <Input
                id="group-name"
                className="font-sans"
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                required
              />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="group-email">Contact email</Label>
                <Input
                  type="email"
                  id="group-email"
                  className="font-sans"
                  placeholder="Optional"
                  value={formData.contact_email}
                  onChange={(e) => setFormData({ ...formData, contact_email: e.target.value })}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="group-phone">Phone</Label>
                <Input
                  id="group-phone"
                  placeholder="Optional"
                  value={formData.contact_phone}
                  onChange={(e) => setFormData({ ...formData, contact_phone: e.target.value })}
                />
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="group-notes">Notes</Label>
              <Textarea
                id="group-notes"
                value={formData.notes}
                onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
                placeholder="Internal notes about this group…"
              />
            </div>
            <DialogFooter>
              <Button variant="secondary" type="button" onClick={() => setIsAddOpen(false)}>
                Cancel
              </Button>
              <Button type="submit">Save group</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
};
