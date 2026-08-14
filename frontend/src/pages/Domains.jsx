import React, { useEffect, useState, useCallback } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Plus, Trash2, Globe } from 'lucide-react';
import { api } from '../lib/api';
import { useLocale } from '../contexts/LocaleContext';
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
  const { t, plural } = useLocale();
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

  useEffect(() => {
    if (searchParams.get('add') === '1') {
      const next = new URLSearchParams(searchParams);
      next.delete('add');
      setSearchParams(next, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  const fetchData = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const [domainsData, groupsData] = await Promise.all([
        api.domains.list(),
        api.groups.list()
      ]);
      setDomains(domainsData.domains || []);
      setGroups(groupsData.groups || []);
    } catch (err) {
      console.error('Failed to load domains', err);
      setError(t('domains.loadFailed'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => { fetchData(); }, [fetchData]);

  const handleAddDomain = async (e) => {
    e.preventDefault();
    setAddError('');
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
      setAddError(err.message || 'Failed to add domain');
    }
  };

  const handleDelete = async (id) => {
    if (!window.confirm('Are you sure you want to delete this domain?')) return;
    try {
      await api.domains.delete(id);
      setDomains(domains.filter(d => d.id !== id));
      toast.success(t('domains.deleted'));
    } catch {
      toast.error(t('domains.deleteFailed'));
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
          {domain.last_checked_at ? new Date(domain.last_checked_at).toLocaleString() : t('domains.never')}
        </span>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      className: 'text-end',
      render: (domain) => (
        <div className="flex items-center justify-end gap-2">
          <Link to={`/domains/${domain.id}`} className="no-underline">
            <Button variant="secondary" size="sm">{t('common.view')}</Button>
          </Link>
          <Button
            variant="ghost"
            size="icon"
            onClick={() => handleDelete(domain.id)}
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
        error={error}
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
              <Button variant="secondary" type="button" onClick={() => setIsAddOpen(false)}>
                {t('common.cancel')}
              </Button>
              <Button type="submit">
                {t('domains.add')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
};
