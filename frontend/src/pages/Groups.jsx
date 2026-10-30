import React, { useEffect, useState, useCallback, useRef } from 'react';
import { Plus, Trash2, Mail, Phone, FolderTree } from 'lucide-react';
import { api } from '../lib/api';
import { useLocale } from '../contexts/LocaleContext';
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
  const { t, plural } = useLocale();
  const [groups, setGroups] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [formData, setFormData] = useState({ name: '', contact_email: '', contact_phone: '', notes: '' });
  const [formError, setFormError] = useState('');
  // Pending flags for double-submit/double-delete protection, and a confirm
  // dialog that names the consequence (window.confirm is unstyled, RTL-blind
  // and hardcoded English).
  const [submitting, setSubmitting] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(null);
  const mountedRef = useRef(true);

  useEffect(() => () => { mountedRef.current = false; }, []);

  // Error stored as a key, translated at render — keeps t out of the deps so a
  // language switch does not tear the page down and re-fetch.
  const fetchGroups = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const data = await api.groups.list();
      if (!mountedRef.current) return;
      setGroups(data.groups || []);
    } catch (err) {
      console.error(err);
      if (mountedRef.current) setError('groups.loadFailed');
    } finally {
      if (mountedRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => { fetchGroups(); }, [fetchGroups]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitting) return;
    setFormError('');
    setSubmitting(true);
    try {
      await api.groups.create(formData);
      setIsAddOpen(false);
      setFormData({ name: '', contact_email: '', contact_phone: '', notes: '' });
      toast.success(t('groups.added'), { description: formData.name });
      fetchGroups();
    } catch (err) {
      setFormError(err.message || t('groups.addFailed'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async () => {
    if (!confirmDelete || deleting) return;
    setDeleting(true);
    try {
      await api.groups.delete(confirmDelete.id);
      setGroups(groups.filter(g => g.id !== confirmDelete.id));
      toast.success(t('groups.deleted'));
    } catch {
      toast.error(t('groups.deleteFailed'));
    } finally {
      setDeleting(false);
      setConfirmDelete(null);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        kicker={t('groups.title')}
        title={t('groups.title')}
        sub={t('groups.subtitle')}
        action={
          <Button onClick={() => setIsAddOpen(true)}>
            <Plus aria-hidden="true" />
            {t('groups.add')}
          </Button>
        }
      />

      {error && (
        <Alert variant="destructive">
          <AlertTitle>{t('common.fetchFailed')}</AlertTitle>
          <AlertDescription>{t(error)}</AlertDescription>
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
          title={t('empty.groups')}
          message={t('groups.emptyMessage')}
          actionLabel={t('groups.add')}
          onAction={() => setIsAddOpen(true)}
        />
      ) : (
        <DossierGrid cols="sm:grid-cols-2 lg:grid-cols-3">
          {groups.map((group) => (
            <DossierCell key={group.id} className="group relative space-y-3">
              <Button
                variant="ghost"
                size="icon"
                onClick={() => setConfirmDelete(group)}
                aria-label={t('groups.delete')}
                className="absolute right-3 top-3 opacity-0 transition-opacity hover:text-destructive group-hover:opacity-100"
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" />
              </Button>

              <h3 className="pe-8 font-sans text-base font-medium text-foreground">{group.name}</h3>
              <Badge variant="info" className="w-fit">
                {group.domain_count}{' '}
                {plural(group.domain_count, { one: t('domains.unit.one'), other: t('domains.unit.other') })}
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
            <DialogTitle>{t('groups.add')}</DialogTitle>
            <DialogDescription>
              {t('groups.addDialogDescription')}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSubmit} className="space-y-4">
            {formError && (
              <Alert variant="destructive">
                <AlertTitle>{t('common.error')}</AlertTitle>
                <AlertDescription>{formError}</AlertDescription>
              </Alert>
            )}
            <div className="space-y-2">
              <Label htmlFor="group-name">{t('groups.name')}</Label>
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
                <Label htmlFor="group-email">{t('groups.contactEmail')}</Label>
                <Input
                  type="email"
                  id="group-email"
                  className="font-sans"
                  placeholder={t('common.optional')}
                  value={formData.contact_email}
                  onChange={(e) => setFormData({ ...formData, contact_email: e.target.value })}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="group-phone">{t('common.phone')}</Label>
                <Input
                  id="group-phone"
                  placeholder={t('common.optional')}
                  value={formData.contact_phone}
                  onChange={(e) => setFormData({ ...formData, contact_phone: e.target.value })}
                />
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="group-notes">{t('common.notes')}</Label>
              <Textarea
                id="group-notes"
                value={formData.notes}
                onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
                placeholder={t('groups.placeholder.notes')}
              />
            </div>
            <DialogFooter>
              <Button variant="secondary" type="button" onClick={() => setIsAddOpen(false)} disabled={submitting}>
                {t('common.cancel')}
              </Button>
              <Button type="submit" disabled={submitting}>
                {submitting ? t('common.saving') : t('groups.save')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Delete confirmation — names the consequence instead of "are you sure" */}
      <Dialog open={!!confirmDelete} onOpenChange={(open) => { if (!open) setConfirmDelete(null); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t('groups.deleteConfirmTitle')}</DialogTitle>
            <DialogDescription>{t('groups.deleteConfirmBody')}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setConfirmDelete(null)} disabled={deleting}>
              {t('common.cancel')}
            </Button>
            <Button variant="destructive" onClick={handleDelete} disabled={deleting}>
              {deleting ? t('common.saving') : t('common.delete')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};
