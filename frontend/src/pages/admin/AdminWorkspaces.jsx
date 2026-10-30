import React, { useEffect, useState, useCallback } from 'react';
import { Building2 } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { api } from '../../lib/api';
import { useLocale } from '../../contexts/LocaleContext';
import { formatDate } from '../../lib/format';
import { PageHeader } from '@/components/ui/page-header';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { DataTable } from '@/components/ui/data-table';
import { PaginationFooter } from '@/components/ui/pagination-footer';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { toast } from 'sonner';

// DOSSIER REGISTER (CLAUDE.md v2.2 Phase 7). Logic preserved from
// AdminWorkspaces.jsx (formerly AdminAgencies.jsx) — api.admin.workspaces.list/update.

function statusVariant(status) {
  const map = { active: 'success', trialing: 'warning', past_due: 'down', canceled: 'pending' };
  return map[status] || 'pending';
}

export const AdminWorkspaces = () => {
  const { t, locale } = useLocale();
  const { isAdmin } = useAuth();
  const [workspaces, setWorkspaces] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [editingId, setEditingId] = useState(null);
  const [editData, setEditData] = useState({});
  const [saving, setSaving] = useState(false);
  // The admin list is paginated server-side now — an unbounded one used to
  // pull every workspace and every domain row to count in JS.
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState({ pages: 1, total: 0 });

  const fetchWorkspaces = useCallback(async (targetPage = page) => {
    try {
      setLoading(true);
      setError(null);
      const data = await api.admin.workspaces.list({ page: targetPage });
      setWorkspaces(data.workspaces || []);
      setPagination({
        pages: data.pagination?.totalPages || 1,
        total: data.pagination?.total || 0,
      });
    } catch (err) {
      console.error(err);
      setError('admin.loadWorkspacesFailed');
    } finally {
      setLoading(false);
    }
  }, [page]);

  useEffect(() => { fetchWorkspaces(page); }, [fetchWorkspaces, page]);

  const startEditing = (workspace) => {
    setEditingId(workspace.id);
    setEditData({
      plan_tier: workspace.plan_tier,
      max_domains: workspace.max_domains,
      subscription_status: workspace.subscription_status,
    });
  };

  const handleSave = async (id) => {
    setSaving(true);
    try {
      await api.admin.workspaces.update(id, editData);
      setEditingId(null);
      toast.success(t('admin.workspaceUpdated'));
      fetchWorkspaces();
    } catch (err) {
      toast.error(t('admin.workspaceUpdateFailed'), { description: err.message });
    } finally {
      setSaving(false);
    }
  };

  if (!isAdmin) {
    return (
      <Card>
        <CardContent className="p-8 text-center">
          <p className="font-mono text-[0.6875rem] uppercase tracking-(--tracking-header) text-status-down">
            {t('admin.accessDenied')}
          </p>
        </CardContent>
      </Card>
    );
  }

  const columns = [
    {
      key: 'name',
      header: t('admin.workspace'),
      render: (workspace) => <span className="font-medium text-foreground">{workspace.name}</span>,
    },
    {
      key: 'email',
      header: t('common.email'),
      render: (workspace) => (
        <span dir="ltr" className="inline-block text-start font-mono text-[0.8rem] text-muted-foreground">{workspace.email}</span>
      ),
    },
    {
      key: 'plan_tier',
      header: t('common.plan'),
      render: (workspace) =>
        editingId === workspace.id ? (
          <Select
            value={editData.plan_tier}
            onValueChange={(v) => setEditData({ ...editData, plan_tier: v })}
          >
            <SelectTrigger className="h-8 w-[140px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="starter">{t('billing.plan.starter')}</SelectItem>
              <SelectItem value="professional">{t('billing.plan.professional')}</SelectItem>
              <SelectItem value="enterprise">{t('billing.plan.enterprise')}</SelectItem>
            </SelectContent>
          </Select>
        ) : (
          <Badge variant="secondary">{workspace.plan_tier}</Badge>
        ),
    },
    {
      key: 'domains',
      header: t('nav.domains'),
      render: (workspace) =>
        editingId === workspace.id ? (
          <Input
            type="number"
            className="h-8 w-[80px]"
            value={editData.max_domains}
            onChange={(e) => setEditData({ ...editData, max_domains: Math.max(1, parseInt(e.target.value) || 1) })}
            min={1}
          />
        ) : (
          <span className="font-mono text-[0.8rem] text-foreground">
            {workspace.domain_count} / {workspace.max_domains}
          </span>
        ),
    },
    {
      key: 'status',
      header: t('common.status'),
      render: (workspace) =>
        editingId === workspace.id ? (
          <Select
            value={editData.subscription_status}
            onValueChange={(v) => setEditData({ ...editData, subscription_status: v })}
          >
            <SelectTrigger className="h-8 w-[130px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="trialing">{t('billing.status.trialing')}</SelectItem>
              <SelectItem value="active">{t('common.active')}</SelectItem>
              <SelectItem value="past_due">{t('billing.status.pastDue')}</SelectItem>
              <SelectItem value="canceled">{t('billing.status.canceled')}</SelectItem>
            </SelectContent>
          </Select>
        ) : (
          <Badge variant={statusVariant(workspace.subscription_status)}>
            {workspace.subscription_status}
          </Badge>
        ),
    },
    {
      key: 'created_at',
      header: t('admin.registered'),
      render: (workspace) => (
        <span className="whitespace-nowrap font-mono text-[0.8rem] text-muted-foreground">
          {formatDate(workspace.created_at, locale)}
        </span>
      ),
    },
    {
      key: 'actions',
      header: '',
      className: 'text-end',
      render: (workspace) =>
        editingId === workspace.id ? (
          <div className="flex items-center justify-end gap-2">
            <Button size="sm" onClick={() => handleSave(workspace.id)} disabled={saving}>
              {saving ? t('common.saving') : t('common.save')}
            </Button>
            <Button variant="secondary" size="sm" onClick={() => setEditingId(null)}>
              {t('common.cancel')}
            </Button>
          </div>
        ) : (
          <Button variant="secondary" size="sm" onClick={() => startEditing(workspace)}>
            {t('common.edit')}
          </Button>
        ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        kicker={t('admin.kicker')}
        title={t('admin.allWorkspaces')}
        sub={t('admin.allWorkspacesSubtitle')}
        action={<Badge variant="default">{t('nav.section.admin')}</Badge>}
      />

      <DataTable
        columns={columns}
        rows={workspaces}
        loading={loading}
        error={error ? t(error) : null}
        onRetry={() => fetchWorkspaces()}
        onRetryLabel={t('common.retry')}
        rowKey="id"
        emptyState={{
          icon: Building2,
          title: t('admin.emptyWorkspaces'),
          message: t('admin.emptyWorkspacesMessage'),
        }}
      />

      <PaginationFooter
        page={page}
        pages={pagination.pages}
        onPage={(next) => setPage(Math.min(Math.max(1, next), pagination.pages))}
        pageOf={t('common.pageOf', { page, pages: pagination.pages })}
        ariaPageLabel={(p) => t('invoices.page', { n: p })}
      ariaPrevious={t('common.previousPage')}
      ariaNext={t('common.nextPage')}
      />
    </div>
  );
};
