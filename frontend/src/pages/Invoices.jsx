import React, { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../lib/api';
import { Card, CardHeader, CardBody } from '../components/ui/Card';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';

/* ── Icons ── */
const ReceiptIcon = () => (
  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 14l6-6m-5.5.5h.01m4.99 5h.01M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16l3.5-2 3.5 2 3.5-2 3.5 2z" />
  </svg>
);

const DownloadIcon = () => (
  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
  </svg>
);

const ChevronLeftIcon = () => (
  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 19l-7-7 7-7" />
  </svg>
);

const ChevronRightIcon = () => (
  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 5l7 7-7 7" />
  </svg>
);

/* ── Status → Badge variant mapping ── */
const STATUS_MAP = {
  paid:    { variant: 'success', label: 'Paid' },
  pending: { variant: 'warning', label: 'Pending' },
  void:    { variant: 'neutral', label: 'Void' },
  failed:  { variant: 'danger',  label: 'Failed' },
};

function statusBadge(status) {
  const s = STATUS_MAP[status] || { variant: 'neutral', label: status || 'Unknown' };
  return <Badge variant={s.variant} dot>{s.label}</Badge>;
}

/* ── Format invoice number from UUID ── */
function formatInvoiceNumber(id, createdAt) {
  const date = new Date(createdAt);
  const yy = String(date.getFullYear()).slice(-2);
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const short = id.slice(0, 8).toUpperCase();
  return `INV-${yy}${mm}-${short}`;
}

/* ── Format currency amount ── */
function formatAmount(amount, currency = 'USD') {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency,
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(amount);
}

const LIMIT = 15;


/* ═══════════════════════════════════════════════════════
   INVOICES PAGE
   ═══════════════════════════════════════════════════════ */

export function Invoices() {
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
      setError('Failed to load invoices.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { fetchInvoices(); }, [fetchInvoices]);

  const goToPage = (page) => {
    if (page < 1 || page > pagination.pages) return;
    fetchInvoices(page);
  };

  /* ── Loading skeleton ── */
  if (loading && invoices.length === 0) {
    return (
      <div className="max-w-5xl mx-auto space-y-6 animate-fade-in">
        <div>
          <div className="h-6 w-48 rounded-[var(--radius-sm)] bg-gradient-to-r from-surface-1 via-surface-2 to-surface-1 bg-[length:200%_100%] animate-[shimmer_1.5s_ease-in-out_infinite]" />
          <div className="h-3.5 w-72 mt-2 rounded-[var(--radius-sm)] bg-gradient-to-r from-surface-1 via-surface-2 to-surface-1 bg-[length:200%_100%] animate-[shimmer_1.5s_ease-in-out_infinite]" />
        </div>
        <div className="rounded-[var(--radius-lg)] h-[400px] bg-gradient-to-r from-surface-1 via-surface-2 to-surface-1 bg-[length:200%_100%] animate-[shimmer_1.5s_ease-in-out_infinite]" />
      </div>
    );
  }

  return (
    <div className="max-w-5xl mx-auto space-y-6 animate-fade-in">
      {/* Page header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight">Invoice History</h1>
          <p className="text-text-secondary text-sm mt-1">
            View and download your past invoices.
          </p>
        </div>
        <Link to="/billing">
          <Button variant="secondary" size="sm">
            <span className="flex items-center gap-1.5">
              <ChevronLeftIcon />
              Back to Billing
            </span>
          </Button>
        </Link>
      </div>

      {error && <div className="px-4 py-3 rounded-[var(--radius-sm)] text-[0.8125rem] bg-danger-muted border border-danger/20 text-danger animate-slide-down">{error}</div>}

      {/* Invoice table */}
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <ReceiptIcon />
            <h2 className="font-display text-base font-semibold">
              Invoices
              {pagination.total > 0 && (
                <span className="ml-2 text-text-tertiary font-normal text-sm">({pagination.total})</span>
              )}
            </h2>
          </div>
        </CardHeader>
        <CardBody className="!p-0">
          {invoices.length === 0 && !loading ? (
            <div className="px-5 py-12 text-center">
              <ReceiptIcon />
              <p className="text-text-tertiary text-sm mt-3">No invoices yet.</p>
              <p className="text-text-tertiary text-[0.75rem] mt-1">
                Invoices will appear here after your first payment.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr>
                    <th className="text-left px-5 py-3 text-[0.75rem] font-medium text-text-tertiary uppercase tracking-wider border-b border-border-default bg-surface-0">
                      Date
                    </th>
                    <th className="text-left px-5 py-3 text-[0.75rem] font-medium text-text-tertiary uppercase tracking-wider border-b border-border-default bg-surface-0">
                      Invoice
                    </th>
                    <th className="text-left px-5 py-3 text-[0.75rem] font-medium text-text-tertiary uppercase tracking-wider border-b border-border-default bg-surface-0">
                      Description
                    </th>
                    <th className="text-right px-5 py-3 text-[0.75rem] font-medium text-text-tertiary uppercase tracking-wider border-b border-border-default bg-surface-0">
                      Amount
                    </th>
                    <th className="text-left px-5 py-3 text-[0.75rem] font-medium text-text-tertiary uppercase tracking-wider border-b border-border-default bg-surface-0">
                      Status
                    </th>
                    <th className="text-right px-5 py-3 text-[0.75rem] font-medium text-text-tertiary uppercase tracking-wider border-b border-border-default bg-surface-0">
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {invoices.map(inv => (
                    <tr key={inv.id} className="border-b border-white/[0.03] hover:bg-surface-1 transition-colors">
                      <td className="px-5 py-3.5 text-[0.8125rem] text-text-secondary whitespace-nowrap">
                        {new Date(inv.paid_at || inv.created_at).toLocaleDateString('en-US', {
                          month: 'short', day: 'numeric', year: 'numeric',
                        })}
                      </td>
                      <td className="px-5 py-3.5 text-[0.8125rem] text-text-tertiary font-mono whitespace-nowrap">
                        {formatInvoiceNumber(inv.id, inv.created_at)}
                      </td>
                      <td className="px-5 py-3.5 text-[0.8125rem] text-text-primary">
                        {inv.description}
                      </td>
                      <td className="px-5 py-3.5 text-[0.8125rem] text-text-primary font-semibold text-right whitespace-nowrap">
                        {formatAmount(inv.amount, inv.currency)}
                      </td>
                      <td className="px-5 py-3.5">
                        {statusBadge(inv.status)}
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        {inv.receipt_url ? (
                          <a
                            href={inv.receipt_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[var(--radius-sm)]
                                       text-[0.75rem] font-medium text-brand-400
                                       hover:bg-brand-500/10 transition-colors no-underline"
                          >
                            <DownloadIcon />
                            Receipt
                          </a>
                        ) : (
                          <span className="text-[0.75rem] text-text-tertiary">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Pagination */}
          {pagination.pages > 1 && (
            <div className="flex items-center justify-between px-5 py-3 border-t border-border-default">
              <p className="text-[0.75rem] text-text-tertiary">
                Page {pagination.page} of {pagination.pages}
              </p>
              <div className="flex items-center gap-1.5">
                <button
                  onClick={() => goToPage(pagination.page - 1)}
                  disabled={pagination.page <= 1}
                  className="p-1.5 rounded-[var(--radius-sm)] text-text-secondary
                             hover:bg-surface-2 hover:text-text-primary
                             disabled:opacity-30 disabled:cursor-not-allowed
                             transition-colors cursor-pointer border-none bg-transparent"
                >
                  <ChevronLeftIcon />
                </button>
                {Array.from({ length: pagination.pages }, (_, i) => i + 1)
                  .filter(p => p === 1 || p === pagination.pages || Math.abs(p - pagination.page) <= 1)
                  .reduce((acc, p, i, arr) => {
                    if (i > 0 && p - arr[i - 1] > 1) acc.push('...');
                    acc.push(p);
                    return acc;
                  }, [])
                  .map((p, i) =>
                    p === '...' ? (
                      <span key={`ellipsis-${i}`} className="px-1 text-text-tertiary text-[0.75rem]">...</span>
                    ) : (
                      <button
                        key={p}
                        onClick={() => goToPage(p)}
                        className={`min-w-[2rem] h-8 rounded-[var(--radius-sm)] text-[0.8125rem] font-medium
                                    transition-colors cursor-pointer border-none
                                    ${p === pagination.page
                                      ? 'bg-brand-500/15 text-brand-400'
                                      : 'bg-transparent text-text-secondary hover:bg-surface-2 hover:text-text-primary'
                                    }`}
                      >
                        {p}
                      </button>
                    )
                  )}
                <button
                  onClick={() => goToPage(pagination.page + 1)}
                  disabled={pagination.page >= pagination.pages}
                  className="p-1.5 rounded-[var(--radius-sm)] text-text-secondary
                             hover:bg-surface-2 hover:text-text-primary
                             disabled:opacity-30 disabled:cursor-not-allowed
                             transition-colors cursor-pointer border-none bg-transparent"
                >
                  <ChevronRightIcon />
                </button>
              </div>
            </div>
          )}
        </CardBody>
      </Card>
    </div>
  );
}
