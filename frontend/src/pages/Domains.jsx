import React, { useEffect, useState, useCallback, useRef } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Plus, Trash2, Globe } from 'lucide-react';
import { api } from '../lib/api';
import { useLocale } from '../contexts/LocaleContext';
import { formatDateTime } from '../lib/format';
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
// Domains.jsx.legacy (api.domains.list/create/delete + api.groups.list).

// Radix Select treats value="" as "no selection", which would swallow the
// placeholder and make the option unselectable. Use an explicit sentinel and
// map it back to null on submit.
const NO_GROUP = '__none__';

// Module scope, so it cannot call the t() hook. It returns a translation key
// and the caller resolves it at render — same pattern as the sidebar nav.
function statusBadge(status) {
  const map = {
    healthy:     { key: 'domains.status.online',     variant: 'success' },
    down:        { key: 'domains.status.offline',    variant: 'down' },
    defaced:     { key: 'domains.status.defaced',    variant: 'down' },
    ssl_warning: { key: 'domains.status.sslWarning', variant: 'warning' },
    pending:     { key: 'domains.status.pending',    variant: 'pending' },
  };
  return map[status] || map.pending;
}

export const Domains = () => {
  const { t, plural, locale } = useLocale();
  const [searchParams, setSearchParams] = useSearchParams();
  const [domains, setDomains] = useState([]);
  const [groups, setGroups] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  // ?add=1 opens the form on arrival, so the onboarding CTAs on the Dashboard
  // land a new user in the add-domain form instead of on a page with another
  // button to find. The param is consumed immediately: it should not survive a
  // reload or a back-navigation into this page.
  const [isAddOpen, setIsAddOpen] = useState(() => searchParams.get('add') === '1');
  const [newUrl, setNewUrl] = useState('');
  const [newGroupId, setNewGroupId] = useState('');
  const [addError, setAddError] = useState('');
  // Pending flags: a double-click must not create a domain twice or fire two
  // DELETEs, and the confirm dialog names the consequence before it happens.
  const [submitting, setSubmitting] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(null);

  useEffect(() => {
    if (searchParams.get('add') === '1') {
      const next = new URLSearchParams(searchParams);
      next.delete('add');
      setSearchParams(next, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  // Errors are stored as catalog keys and translated at render: translating in
  // the catch would make `t` a dependency and re-fetch everything on a language
  // switch. The mounted ref stops a stale response from overwriting the state
  // of a page that has already unmounted (StrictMode double-mounts in dev).
  const mountedRef = useRef(true);
  useEffect(() => () => { mountedRef.current = false; }, []);

  const fetchData = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const [domainsData, groupsData] = await Promise.all([
        api.domains.list(),
        api.groups.list()
      ]);
      if (!mountedRef.current) return;
      setDomains(domainsData.domains || []);
      setGroups(groupsData.groups || []);
    } catch (err) {
      console.error('Failed to load domains', err);
      if (mountedRef.current) setError('domains.loadFailed');
    } finally {
      if (mountedRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => { fetchData(); }, [fetchData]);

  const handleAddDomain = async (e) => {
    e.preventDefault();
    if (submitting) return;
    setAddError('');
    setSubmitting(true);
    try {
      await api.domains.create({
        url: newUrl,
        group_id: newGroupId === NO_GROUP ? null : newGroupId || null,
      });
      setIsAddOpen(false);
      setNewUrl('');
      setNewGroupId('');
      toast.success(t('domains.enrolled'), { description: newUrl });
      fetchData();
    } catch (err) {
      setAddError(err.message || t('domains.addFailed'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async () => {
    if (!confirmDelete || deleting) return;
    setDeleting(true);
    try {
      await api.domains.delete(confirmDelete.id);
      setDomains(domains.filter(d => d.id !== confirmDelete.id));
      toast.success(t('domains.deleted'));
    } catch {
      toast.error(t('domains.deleteFailed'));
    } finally {
      setDeleting(false);
      setConfirmDelete(null);
    }
  };

  const columns = [
    {
      key: 'url',
      header: t('domains.url'),
      render: (domain) => (
        <div className="flex items-center gap-2.5 font-medium text-foreground">
          <StatusDot status={domain.last_status || 'unknown'} />
          <span dir="ltr" className="inline-block text-start font-mono text-[0.8rem]">{domain.url}</span>
          {!domain.is_active && <Badge variant="pending">{t('domains.status.paused')}</Badge>}
        </div>
      ),
    },
    {
      key: 'group',
      header: t('domains.group'),
      render: (domain) => (
        <span className="text-muted-foreground">{domain.group?.name || '—'}</span>
      ),
    },
    {
      key: 'status',
      header: t('common.status'),
      render: (domain) => {
        const { key, variant } = statusBadge(domain.last_status);
        return <Badge variant={variant}>{t(key)}</Badge>;
      },
    },
    {
      key: 'last_checked_at',
      header: t('domains.lastChecked'),
      render: (domain) => (
        <span className="whitespace-nowrap font-mono text-[0.8rem] text-muted-foreground">
          {domain.last_checked_at ? formatDateTime(domain.last_checked_at, locale) : t('domains.never')}
        </span>
      ),
    },
    {
      key: 'actions',
      header: t('common.actions'),
      className: 'text-end',
      render: (domain) => (
        <div className="flex items-center justify-end gap-2">
          <Link to={`/domains/${domain.id}`} className="no-underline">
            <Button variant="secondary" size="sm">{t('common.view')}</Button>
          </Link>
          <Button
            variant="ghost"
            size="icon"
            onClick={() => setConfirmDelete(domain)}
            aria-label={t('domains.delete')}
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
        kicker={t('domains.kicker')}
        title={t('domains.title')}
        sub={t('domains.subtitle')}
        action={
          <div className="flex items-center gap-3">
            {!loading && domains.length > 0 && (
              <Badge variant="secondary">
                {domains.length}{' '}
                {plural(domains.length, { one: t('domains.unit.one'), other: t('domains.unit.other') })}
              </Badge>
            )}
            <Button onClick={() => setIsAddOpen(true)}>
              <Plus aria-hidden="true" />
              {t('domains.add')}
            </Button>
          </div>
        }
      />

      <DataTable
        columns={columns}
        rows={domains}
        loading={loading}
        error={error ? t(error) : null}
        onRetry={fetchData}
        onRetryLabel={t('common.retry')}
        rowKey="id"
        emptyState={{
          icon: Globe,
          title: t('empty.domains'),
          message: t('domains.emptyMessage'),
          actionLabel: t('domains.addFirst'),
          onAction: () => setIsAddOpen(true),
        }}
      />

      {/* Add Domain dialog */}
      <Dialog open={isAddOpen} onOpenChange={setIsAddOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t('domains.add')}</DialogTitle>
            <DialogDescription>
              {t('domains.addDialogDescription')}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleAddDomain} className="space-y-4">
            {addError && (
              <Alert variant="destructive">
                <AlertTitle>{t('common.error')}</AlertTitle>
                <AlertDescription>{addError}</AlertDescription>
              </Alert>
            )}
            <div className="space-y-2">
              <Label htmlFor="add-domain-group">{t('domains.groupOptional')}</Label>
              <Select value={newGroupId} onValueChange={setNewGroupId}>
                <SelectTrigger id="add-domain-group">
                  <SelectValue placeholder={t('domains.noGroup')} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NO_GROUP}>{t('domains.noGroup')}</SelectItem>
                  {groups.map((g) => (
                    <SelectItem key={g.id} value={g.id}>{g.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="add-domain-url">{t('domains.websiteUrl')}</Label>
              <Input
                type="url"
                id="add-domain-url"
                placeholder={t('domains.placeholder.url')}
                value={newUrl}
                onChange={(e) => setNewUrl(e.target.value)}
                required
              />
            </div>
            <DialogFooter>
              <Button variant="secondary" type="button" onClick={() => setIsAddOpen(false)} disabled={submitting}>
                {t('common.cancel')}
              </Button>
              <Button type="submit" disabled={submitting}>
                {submitting ? t('common.saving') : t('domains.add')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Delete confirmation — names the consequence instead of "are you sure" */}
      <Dialog open={!!confirmDelete} onOpenChange={(open) => { if (!open) setConfirmDelete(null); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t('domains.deleteConfirmTitle')}</DialogTitle>
            <DialogDescription>
              <span dir="ltr" className="block font-mono text-[0.8rem]">{confirmDelete?.url}</span>
              {t('domains.deleteConfirmBody')}
            </DialogDescription>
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
