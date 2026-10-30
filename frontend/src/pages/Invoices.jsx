import React, { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Download, Receipt } from 'lucide-react';
import { api } from '../lib/api';
import { useLocale } from '../contexts/LocaleContext';
import { formatDate } from '../lib/format';
import { PageHeader } from '@/components/ui/page-header';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DataTable } from '@/components/ui/data-table';
import { PaginationFooter } from '@/components/ui/pagination-footer';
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
  const { t, locale } = useLocale();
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
          {formatDate(inv.paid_at || inv.created_at, locale)}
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
      <PaginationFooter
        page={pagination.page}
        pages={pagination.pages}
        onPage={goToPage}
        pageOf={t('common.pageOf', { page: pagination.page, pages: pagination.pages })}
        ariaPageLabel={(p) => t('invoices.page', { n: p })}
      ariaPrevious={t('common.previousPage')}
      ariaNext={t('common.nextPage')}
      />
    </div>
  );
}
