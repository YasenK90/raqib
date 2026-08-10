import React, { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Download, Receipt } from 'lucide-react';
import { api } from '../lib/api';
import { useLocale } from '../contexts/LocaleContext';
import { PageHeader } from '@/components/ui/page-header';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DataTable } from '@/components/ui/data-table';
import { Skeleton } from '@/components/ui/skeleton';

// DOSSIER REGISTER (CLAUDE.md v2.2 Phase 6). Logic preserved verbatim from
// Invoices.jsx.legacy (api.billing.invoices with pagination).

const STATUS_MAP = {
  paid:    { variant: 'success', key: 'invoices.status.paid' },
  pending: { variant: 'warning', key: 'invoices.status.pending' },
  void:    { variant: 'pending', key: 'invoices.status.void' },
  failed:  { variant: 'down',    key: 'invoices.status.failed' },
};

function formatInvoiceNumber(id, createdAt) {
  const date = new Date(createdAt);
  const yy = String(date.getFullYear()).slice(-2);
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const short = id.slice(0, 8).toUpperCase();
  return `INV-${yy}${mm}-${short}`;
}

function formatAmount(amount, currency = 'USD') {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency,
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(amount);
}

const LIMIT = 15;

export function Invoices() {
  const { t } = useLocale();
  const [invoices, setInvoices] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, pages: 1, total: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const fetchInvoices = useCallback(async (page = 1) => {
    try {
      setLoading(true);
      setError('');
      const res = await api.billing.invoices({ page, limit: LIMIT });
      setInvoices(res.invoices || []);
      setPagination(res.pagination || { page, pages: 1, total: 0 });
    } catch {
      setError(t('invoices.loadFailed'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => { fetchInvoices(); }, [fetchInvoices]);

  const goToPage = (page) => {
    if (page < 1 || page > pagination.pages) return;
    fetchInvoices(page);
  };

  const columns = [
    {
      key: 'date',
      header: t('invoices.date'),
      render: (inv) => (
        <span className="whitespace-nowrap font-mono text-[0.8rem] text-muted-foreground">
          {new Date(inv.paid_at || inv.created_at).toLocaleDateString('en-US', {
            month: 'short', day: 'numeric', year: 'numeric',
          })}
        </span>
      ),
    },
    {
      key: 'invoice',
      header: t('invoices.invoice'),
      render: (inv) => (
        <span className="whitespace-nowrap font-mono text-[0.8rem] text-muted-foreground">
          {formatInvoiceNumber(inv.id, inv.created_at)}
        </span>
      ),
    },
    {
      key: 'description',
      header: t('invoices.description'),
      render: (inv) => <span className="text-foreground">{inv.description}</span>,
    },
    {
      key: 'amount',
      header: t('invoices.amount'),
      className: 'text-end',
      render: (inv) => (
        <span className="whitespace-nowrap font-mono text-[0.8rem] font-medium text-foreground">
          {formatAmount(inv.amount, inv.currency)}
        </span>
      ),
    },
    {
      key: 'status',
      header: t('common.status'),
      render: (inv) => {
        const s = STATUS_MAP[inv.status] || { variant: 'pending', key: 'invoices.status.unknown' };
        return <Badge variant={s.variant}>{t(s.key)}</Badge>;
      },
    },
    {
      key: 'actions',
      header: '',
      className: 'text-end',
      render: (inv) =>
        inv.receipt_url ? (
          <a
            href={inv.receipt_url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 font-mono text-[0.6875rem] uppercase tracking-(--tracking-button) text-status-info no-underline hover:text-foreground"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            {t('invoices.receipt')}
          </a>
        ) : (
          <span className="font-mono text-[0.6875rem] text-muted-foreground">—</span>
        ),
    },
  ];

  if (loading && invoices.length === 0) {
    return (
      <div className="mx-auto max-w-5xl space-y-6">
        <Skeleton className="h-6 w-48" />
        <Skeleton className="h-3.5 w-72" />
        <Skeleton className="h-[400px] w-full" />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeader
        kicker={t('invoices.kicker')}
        title={t('invoices.title')}
        sub={t('invoices.subtitle')}
        action={
          <Link to="/billing" className="no-underline">
            <Button variant="secondary" size="sm">
              <ChevronLeft className="icon-directional h-3.5 w-3.5" aria-hidden="true" />
              {t('invoices.backToBilling')}
            </Button>
          </Link>
        }
      />

      <DataTable
        columns={columns}
        rows={invoices}
        loading={loading}
        error={error}
        rowKey="id"
        emptyState={{
          icon: Receipt,
          title: t('empty.invoices'),
          message: t('invoices.emptyMessage'),
        }}
      />

      {/* Pagination */}
      {pagination.pages > 1 && (
        <div className="flex items-center justify-between border border-border bg-card px-5 py-3">
          <p className="font-mono text-[0.6875rem] uppercase tracking-(--tracking-badge) text-muted-foreground">
            Page {pagination.page} of {pagination.pages}
          </p>
          <div className="flex items-center gap-1.5">
            <Button
              variant="ghost"
              size="icon"
              onClick={() => goToPage(pagination.page - 1)}
              disabled={pagination.page <= 1}
              aria-label={t('common.previousPage')}
            >
              <ChevronLeft className="icon-directional h-4 w-4" aria-hidden="true" />
            </Button>
            {Array.from({ length: pagination.pages }, (_, i) => i + 1)
              .filter((p) => p === 1 || p === pagination.pages || Math.abs(p - pagination.page) <= 1)
              .reduce((acc, p, i, arr) => {
                if (i > 0 && p - arr[i - 1] > 1) acc.push('...');
                acc.push(p);
                return acc;
              }, [])
              .map((p, i) =>
                p === '...' ? (
                  <span key={`ellipsis-${i}`} className="px-1 font-mono text-[0.6875rem] text-muted-foreground">
                    …
                  </span>
                ) : (
                  <Button
                    key={p}
                    variant={p === pagination.page ? 'default' : 'ghost'}
                    size="icon"
                    onClick={() => goToPage(p)}
                    aria-label={t('invoices.page', { n: p })}
                    aria-current={p === pagination.page ? 'page' : undefined}
                  >
                    {p}
                  </Button>
                )
              )}
            <Button
              variant="ghost"
              size="icon"
              onClick={() => goToPage(pagination.page + 1)}
              disabled={pagination.page >= pagination.pages}
              aria-label={t('common.nextPage')}
            >
              <ChevronRight className="icon-directional h-4 w-4" aria-hidden="true" />
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
