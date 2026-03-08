import React, { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { api } from '../lib/api';
import { Button } from '../components/ui/Button';
import { Card, CardHeader, CardBody } from '../components/ui/Card';
import { Badge } from '../components/ui/Badge';

/* ── Icons ── */
const CheckIcon = () => (
  <svg className="w-4 h-4 shrink-0 text-success" fill="none" stroke="currentColor" viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M5 13l4 4L19 7" />
  </svg>
);

const XIcon = () => (
  <svg className="w-4 h-4 shrink-0 text-text-tertiary" fill="none" stroke="currentColor" viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" />
  </svg>
);

const ShieldIcon = () => (
  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
  </svg>
);

const BoltIcon = () => (
  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M13 10V3L4 14h7v7l9-11h-7z" />
  </svg>
);

const CrownIcon = () => (
  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M5 3l3.057 7.134L12 7l3.943 3.134L19 3m-1 15H6a2 2 0 01-2-2v-1h16v1a2 2 0 01-2 2z" />
  </svg>
);

const ReceiptIcon = () => (
  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 14l6-6m-5.5.5h.01m4.99 5h.01M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16l3.5-2 3.5 2 3.5-2 3.5 2z" />
  </svg>
);

/* ── Feature definitions per plan ── */
const PLAN_FEATURES = {
  starter: [
    { text: 'Up to 10 monitored domains', included: true },
    { text: '5-minute check intervals', included: true },
    { text: 'Uptime & defacement detection', included: true },
    { text: 'SSL certificate monitoring', included: true },
    { text: 'WhatsApp alerts', included: false },
    { text: 'Weekly PDF reports', included: false },
    { text: 'Priority support', included: false },
  ],
  professional: [
    { text: 'Up to 50 monitored domains', included: true },
    { text: '1-minute check intervals', included: true },
    { text: 'Uptime & defacement detection', included: true },
    { text: 'SSL certificate monitoring', included: true },
    { text: 'WhatsApp alerts', included: true },
    { text: 'Weekly PDF reports', included: true },
    { text: 'Priority support', included: false },
  ],
  enterprise: [
    { text: 'Up to 200 monitored domains', included: true },
    { text: '30-second check intervals', included: true },
    { text: 'Uptime & defacement detection', included: true },
    { text: 'SSL certificate monitoring', included: true },
    { text: 'WhatsApp alerts', included: true },
    { text: 'Weekly PDF reports', included: true },
    { text: 'Priority support', included: true },
  ],
};

const PLAN_META = {
  starter:      { icon: ShieldIcon, accent: 'text-text-secondary', ring: 'border-border-default' },
  professional: { icon: BoltIcon,   accent: 'text-brand-400',      ring: 'border-brand-500/40 shadow-glow' },
  enterprise:   { icon: CrownIcon,  accent: 'text-warning',        ring: 'border-warning/30' },
};

const STATUS_BADGE = {
  active:   { variant: 'success', label: 'Active' },
  trialing: { variant: 'warning', label: 'Trial' },
  past_due: { variant: 'danger',  label: 'Past Due' },
  canceled: { variant: 'neutral', label: 'Canceled' },
};

const TIER_ORDER = ['starter', 'professional', 'enterprise'];

function tierIndex(tier) {
  return TIER_ORDER.indexOf(tier);
}


/* ═══════════════════════════════════════════════════════
   CONFIRMATION MODAL
   ═══════════════════════════════════════════════════════ */

function ConfirmModal({ open, title, children, confirmLabel, confirmVariant = 'primary', loading, onConfirm, onCancel }) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 animate-fade-in"
         onClick={onCancel}>
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" />
      <div
        className="relative bg-surface-0 border border-border-default rounded-[var(--radius-lg)]
                    w-full max-w-md shadow-elevated animate-scale-in"
        onClick={e => e.stopPropagation()}
      >
        <div className="px-6 py-5 border-b border-border-default">
          <h2 className="font-display text-lg font-semibold">{title}</h2>
        </div>
        <div className="px-6 py-5 text-sm text-text-secondary leading-relaxed">
          {children}
        </div>
        <div className="px-6 py-4 border-t border-border-default flex justify-end gap-3">
          <Button variant="secondary" size="md" onClick={onCancel} disabled={loading}>
            Cancel
          </Button>
          <Button variant={confirmVariant} size="md" onClick={onConfirm} loading={loading}>
            {confirmLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}


/* ═══════════════════════════════════════════════════════
   PLAN CARD
   ═══════════════════════════════════════════════════════ */

function PlanCard({ plan, currentTier, subscriptionStatus, cancelAtPeriodEnd, onAction }) {
  const tier = plan.tier;
  const meta = PLAN_META[tier];
  const features = PLAN_FEATURES[tier];
  const isCurrent = tier === currentTier;
  const isHigher = tierIndex(tier) > tierIndex(currentTier);
  const isLower = tierIndex(tier) < tierIndex(currentTier);
  const isFeatured = tier === 'professional';
  const IconComp = meta.icon;

  let actionButton = null;

  if (isCurrent) {
    actionButton = (
      <Button variant="secondary" size="lg" disabled className="w-full">
        Current plan
      </Button>
    );
  } else if (isHigher) {
    actionButton = (
      <Button variant="primary" size="lg" className="w-full" onClick={() => onAction(tier, 'upgrade')}>
        Upgrade to {plan.label}
      </Button>
    );
  } else if (isLower && subscriptionStatus === 'active') {
    actionButton = (
      <Button variant="outline" size="lg" className="w-full" onClick={() => onAction(tier, 'downgrade')}>
        Downgrade to {plan.label}
      </Button>
    );
  }

  return (
    <div className={`
      relative flex flex-col bg-surface-1 border rounded-[var(--radius-lg)] overflow-hidden
      transition-all duration-[var(--duration-normal)]
      ${isFeatured ? meta.ring : 'border-border-default hover:border-border-hover'}
    `}>
      {/* Featured ribbon */}
      {isFeatured && (
        <div className="bg-gradient-to-r from-brand-600 to-brand-500 text-white text-center
                        text-[0.6875rem] font-semibold uppercase tracking-wider py-1.5">
          Most Popular
        </div>
      )}

      <div className="p-6 flex flex-col flex-1">
        {/* Header */}
        <div className="flex items-center gap-3 mb-4">
          <div className={`w-9 h-9 rounded-[var(--radius-sm)] flex items-center justify-center
                          ${tier === 'professional' ? 'bg-brand-500/15 text-brand-400'
                            : tier === 'enterprise' ? 'bg-warning-muted text-warning'
                            : 'bg-surface-3 text-text-secondary'}`}>
            <IconComp />
          </div>
          <div>
            <h3 className={`font-display text-base font-semibold ${meta.accent}`}>{plan.label}</h3>
          </div>
          {isCurrent && (
            <Badge variant="brand" className="ml-auto">Current</Badge>
          )}
        </div>

        {/* Price */}
        <div className="mb-6">
          <div className="flex items-baseline gap-1">
            <span className="font-display text-3xl font-bold text-text-primary">
              {plan.price === 0 ? 'Free' : `$${plan.price}`}
            </span>
            {plan.price > 0 && (
              <span className="text-sm text-text-tertiary">/month</span>
            )}
          </div>
          <p className="text-[0.8125rem] text-text-tertiary mt-1">
            {tier === 'starter' && 'Get started with essential monitoring'}
            {tier === 'professional' && 'For growing agencies with active clients'}
            {tier === 'enterprise' && 'For large agencies managing portfolios'}
          </p>
        </div>

        {/* Features */}
        <div className="space-y-3 mb-8 flex-1">
          {features.map((f, i) => (
            <div key={i} className="flex items-center gap-2.5 text-[0.8125rem]">
              {f.included ? <CheckIcon /> : <XIcon />}
              <span className={f.included ? 'text-text-primary' : 'text-text-tertiary'}>
                {f.text}
              </span>
            </div>
          ))}
        </div>

        {/* Action */}
        {actionButton}
      </div>
    </div>
  );
}


/* ═══════════════════════════════════════════════════════
   INVOICE TABLE
   ═══════════════════════════════════════════════════════ */

function InvoiceTable({ invoices }) {
  if (!invoices || invoices.length === 0) return null;

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center gap-2">
          <ReceiptIcon />
          <h2 className="font-display text-base font-semibold">Payment History</h2>
        </div>
      </CardHeader>
      <CardBody className="!p-0">
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr>
                <th className="text-left px-5 py-3 text-[0.75rem] font-medium text-text-tertiary uppercase tracking-wider border-b border-border-default bg-surface-0">Date</th>
                <th className="text-left px-5 py-3 text-[0.75rem] font-medium text-text-tertiary uppercase tracking-wider border-b border-border-default bg-surface-0">Description</th>
                <th className="text-left px-5 py-3 text-[0.75rem] font-medium text-text-tertiary uppercase tracking-wider border-b border-border-default bg-surface-0">Amount</th>
                <th className="text-left px-5 py-3 text-[0.75rem] font-medium text-text-tertiary uppercase tracking-wider border-b border-border-default bg-surface-0">Status</th>
              </tr>
            </thead>
            <tbody>
              {invoices.map(inv => (
                <tr key={inv.id} className="border-b border-white/[0.03] hover:bg-surface-1 transition-colors">
                  <td className="px-5 py-3 text-[0.8125rem] text-text-secondary whitespace-nowrap">
                    {new Date(inv.paid_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
                  </td>
                  <td className="px-5 py-3 text-[0.8125rem] text-text-primary">{inv.description}</td>
                  <td className="px-5 py-3 text-[0.8125rem] text-text-primary font-medium">
                    ${inv.amount} {inv.currency}
                  </td>
                  <td className="px-5 py-3">
                    <Badge variant="success" dot>{inv.status}</Badge>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </CardBody>
    </Card>
  );
}


/* ═══════════════════════════════════════════════════════
   BILLING PAGE (main export)
   ═══════════════════════════════════════════════════════ */

export const Billing = () => {
  const { agency, refreshProfile } = useAuth();

  const [plans, setPlans] = useState(null);
  const [billing, setBilling] = useState(null);
  const [invoices, setInvoices] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Modal state
  const [modal, setModal] = useState({ open: false, type: null, tier: null });
  const [actionLoading, setActionLoading] = useState(false);
  const [actionError, setActionError] = useState('');

  // Cancel/reactivate loading
  const [cancelLoading, setCancelLoading] = useState(false);

  const fetchBillingData = useCallback(async () => {
    try {
      setLoading(true);
      const [plansRes, currentRes, invoicesRes] = await Promise.all([
        api.billing.plans(),
        api.billing.current(),
        api.billing.invoices({ page: 1, limit: 10 }),
      ]);
      setPlans(plansRes.plans);
      setBilling(currentRes.billing);
      setInvoices(invoicesRes.invoices || []);
    } catch (err) {
      setError('Failed to load billing information.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { fetchBillingData(); }, [fetchBillingData]);

  /* ── Plan action (upgrade / downgrade) ── */
  const handlePlanAction = (tier, type) => {
    setActionError('');
    setModal({ open: true, type, tier });
  };

  const confirmAction = async () => {
    setActionLoading(true);
    setActionError('');
    try {
      const res = await api.billing.checkout({ target_tier: modal.tier });

      if (res.checkout_url) {
        // Upgrade → redirect to Tap payment
        window.location.href = res.checkout_url;
        return;
      }

      if (res.downgrade_scheduled) {
        // Downgrade scheduled → refresh state
        setModal({ open: false, type: null, tier: null });
        await fetchBillingData();
        await refreshProfile();
      }
    } catch (err) {
      setActionError(err.message || 'Something went wrong. Please try again.');
    } finally {
      setActionLoading(false);
    }
  };

  /* ── Cancel / Reactivate ── */
  const handleCancel = async () => {
    setCancelLoading(true);
    try {
      await api.billing.cancel();
      await fetchBillingData();
      await refreshProfile();
    } catch (err) {
      setError(err.message || 'Failed to cancel subscription.');
    } finally {
      setCancelLoading(false);
    }
  };

  const handleReactivate = async () => {
    setCancelLoading(true);
    try {
      await api.billing.reactivate();
      await fetchBillingData();
      await refreshProfile();
    } catch (err) {
      setError(err.message || 'Failed to reactivate subscription.');
    } finally {
      setCancelLoading(false);
    }
  };

  /* ── Loading skeleton ── */
  if (loading) {
    return (
      <div className="max-w-6xl mx-auto space-y-6 animate-fade-in">
        <div>
          <div className="h-6 w-48 rounded-[var(--radius-sm)] bg-gradient-to-r from-surface-1 via-surface-2 to-surface-1 bg-[length:200%_100%] animate-[shimmer_1.5s_ease-in-out_infinite]" />
          <div className="h-3.5 w-72 mt-2 rounded-[var(--radius-sm)] bg-gradient-to-r from-surface-1 via-surface-2 to-surface-1 bg-[length:200%_100%] animate-[shimmer_1.5s_ease-in-out_infinite]" />
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {[1, 2, 3].map(i => (
            <div key={i} className="rounded-[var(--radius-lg)] h-[480px] bg-gradient-to-r from-surface-1 via-surface-2 to-surface-1 bg-[length:200%_100%] animate-[shimmer_1.5s_ease-in-out_infinite]" />
          ))}
        </div>
      </div>
    );
  }

  const currentTier = billing?.plan_tier || agency?.plan_tier || 'starter';
  const status = billing?.subscription_status || agency?.subscription_status || 'trialing';
  const statusBadge = STATUS_BADGE[status] || STATUS_BADGE.trialing;
  const periodEnd = billing?.current_period_end
    ? new Date(billing.current_period_end).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })
    : null;
  const pendingDowngrade = billing?.pending_plan_tier;
  const cancelAtPeriodEnd = billing?.cancel_at_period_end;

  const planEntries = plans
    ? TIER_ORDER.map(t => plans[t]).filter(Boolean)
    : [];

  const modalPlan = modal.tier && plans ? plans[modal.tier] : null;

  return (
    <div className="max-w-6xl mx-auto space-y-8 animate-fade-in">
      {/* Page header */}
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight">Billing & Plans</h1>
        <p className="text-text-secondary text-sm mt-1">Manage your subscription, compare plans, and view payment history.</p>
      </div>

      {error && <div className="px-4 py-3 rounded-[var(--radius-sm)] text-[0.8125rem] bg-danger-muted border border-danger/20 text-danger animate-slide-down">{error}</div>}

      {/* Current subscription status bar */}
      <Card>
        <CardBody className="!py-4">
          <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
            <div className="flex items-center gap-2.5">
              <span className="text-[0.8125rem] text-text-tertiary">Plan</span>
              <span className="text-[0.8125rem] font-semibold text-text-primary capitalize">{currentTier}</span>
            </div>
            <div className="flex items-center gap-2.5">
              <span className="text-[0.8125rem] text-text-tertiary">Status</span>
              <Badge variant={statusBadge.variant} dot>{statusBadge.label}</Badge>
            </div>
            <div className="flex items-center gap-2.5">
              <span className="text-[0.8125rem] text-text-tertiary">Domains</span>
              <span className="text-[0.8125rem] font-semibold text-text-primary">{billing?.max_domains || agency?.max_domains}</span>
            </div>
            {periodEnd && (
              <div className="flex items-center gap-2.5">
                <span className="text-[0.8125rem] text-text-tertiary">
                  {cancelAtPeriodEnd ? 'Cancels on' : 'Renews on'}
                </span>
                <span className="text-[0.8125rem] font-semibold text-text-primary">{periodEnd}</span>
              </div>
            )}

            {/* Pending downgrade notice */}
            {pendingDowngrade && (
              <Badge variant="warning" className="ml-auto">
                Downgrade to {pendingDowngrade} scheduled
              </Badge>
            )}

            {/* Cancel / Reactivate */}
            {status === 'active' && currentTier !== 'starter' && (
              <div className="ml-auto">
                {cancelAtPeriodEnd ? (
                  <Button variant="outline" size="sm" onClick={handleReactivate} loading={cancelLoading}>
                    Reactivate subscription
                  </Button>
                ) : (
                  <Button variant="ghost" size="sm" onClick={handleCancel} loading={cancelLoading}
                          className="!text-text-tertiary hover:!text-danger">
                    Cancel subscription
                  </Button>
                )}
              </div>
            )}
          </div>
        </CardBody>
      </Card>

      {/* Plan comparison grid */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {planEntries.map(plan => (
          <PlanCard
            key={plan.tier}
            plan={plan}
            currentTier={currentTier}
            subscriptionStatus={status}
            cancelAtPeriodEnd={cancelAtPeriodEnd}
            onAction={handlePlanAction}
          />
        ))}
      </div>

      {/* Invoice history */}
      <InvoiceTable invoices={invoices} />

      {/* View all invoices link */}
      {invoices.length > 0 && (
        <div className="flex justify-center">
          <Link to="/billing/invoices">
            <Button variant="ghost" size="sm">
              View all invoices
            </Button>
          </Link>
        </div>
      )}

      {/* ── Upgrade confirmation modal ── */}
      <ConfirmModal
        open={modal.open && modal.type === 'upgrade'}
        title={`Upgrade to ${modalPlan?.label}`}
        confirmLabel={modalPlan ? `Pay $${modalPlan.price}/mo` : 'Confirm'}
        confirmVariant="primary"
        loading={actionLoading}
        onConfirm={confirmAction}
        onCancel={() => setModal({ open: false, type: null, tier: null })}
      >
        {actionError && <div className="px-4 py-3 rounded-[var(--radius-sm)] text-[0.8125rem] bg-danger-muted border border-danger/20 text-danger mb-4">{actionError}</div>}
        <p>
          You'll be redirected to our secure payment provider to complete the upgrade
          to the <span className="font-semibold text-text-primary">{modalPlan?.label}</span> plan
          at <span className="font-semibold text-text-primary">${modalPlan?.price}/month</span>.
        </p>
        <ul className="mt-4 space-y-2">
          <li className="flex items-center gap-2">
            <CheckIcon />
            <span>Up to {modalPlan?.max_domains} monitored domains</span>
          </li>
          {modalPlan?.whatsapp_alerts && (
            <li className="flex items-center gap-2">
              <CheckIcon />
              <span>WhatsApp alerts enabled</span>
            </li>
          )}
          {modalPlan?.pdf_reports && (
            <li className="flex items-center gap-2">
              <CheckIcon />
              <span>Weekly PDF reports enabled</span>
            </li>
          )}
        </ul>
        <p className="mt-4 text-text-tertiary text-[0.75rem]">
          Your card will be charged immediately. You can cancel anytime.
        </p>
      </ConfirmModal>

      {/* ── Downgrade confirmation modal ── */}
      <ConfirmModal
        open={modal.open && modal.type === 'downgrade'}
        title={`Downgrade to ${modalPlan?.label}`}
        confirmLabel="Schedule downgrade"
        confirmVariant="danger"
        loading={actionLoading}
        onConfirm={confirmAction}
        onCancel={() => setModal({ open: false, type: null, tier: null })}
      >
        {actionError && <div className="px-4 py-3 rounded-[var(--radius-sm)] text-[0.8125rem] bg-danger-muted border border-danger/20 text-danger mb-4">{actionError}</div>}
        <p>
          Your plan will be downgraded to <span className="font-semibold text-text-primary">{modalPlan?.label}</span> at
          the end of your current billing period{periodEnd ? ` (${periodEnd})` : ''}.
        </p>
        <div className="mt-4 p-3 rounded-[var(--radius-sm)] bg-warning-muted border border-warning/20">
          <p className="text-warning text-[0.8125rem] font-medium">What changes:</p>
          <ul className="mt-2 space-y-1.5 text-[0.8125rem] text-text-secondary">
            <li>Domain limit reduces to {modalPlan?.max_domains}</li>
            {!modalPlan?.whatsapp_alerts && <li>WhatsApp alerts will be disabled</li>}
            {!modalPlan?.pdf_reports && <li>Weekly PDF reports will be disabled</li>}
          </ul>
        </div>
        <p className="mt-4 text-text-tertiary text-[0.75rem]">
          You'll keep your current plan features until the period ends. No refunds for partial periods.
        </p>
      </ConfirmModal>
    </div>
  );
};
