import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, Crown, Minus, Shield, Zap } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { api } from '../lib/api';
import { useQuery } from '@tanstack/react-query';
import { qk, currentWs } from '../lib/queryClient';
import { useLocale } from '../contexts/LocaleContext';
import { formatDate } from '../lib/format';
import { cn, isCheckoutUrl } from '@/lib/utils';
import { PageHeader } from '@/components/ui/page-header';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DossierGrid, DossierCell } from '@/components/ui/dossier-grid';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { DataTable } from '@/components/ui/data-table';
import { toast } from 'sonner';

// DOSSIER REGISTER (CLAUDE.md v2.2 Phase 6). Logic preserved verbatim from
// Billing.jsx.legacy (api.billing.plans/current/checkout/cancel/reactivate/invoices).

const PLAN_FEATURES = {
  starter: [
    { key: 'billing.feature.domainsUpTo', params: { n: 10 }, included: true },
    { key: 'billing.feature.interval5', included: true },
    { key: 'billing.feature.detection', included: true },
    { key: 'billing.feature.ssl', included: true },
    { key: 'billing.feature.whatsapp', included: false },
    { key: 'billing.feature.pdf', included: false },
    { key: 'billing.feature.support', included: false },
  ],
  professional: [
    { key: 'billing.feature.domainsUpTo', params: { n: 50 }, included: true },
    { key: 'billing.feature.interval1', included: true },
    { key: 'billing.feature.detection', included: true },
    { key: 'billing.feature.ssl', included: true },
    { key: 'billing.feature.whatsapp', included: true },
    { key: 'billing.feature.pdf', included: true },
    { key: 'billing.feature.support', included: false },
  ],
  enterprise: [
    { key: 'billing.feature.domainsUpTo', params: { n: 200 }, included: true },
    { key: 'billing.feature.interval30s', included: true },
    { key: 'billing.feature.detection', included: true },
    { key: 'billing.feature.ssl', included: true },
    { key: 'billing.feature.whatsapp', included: true },
    { key: 'billing.feature.pdf', included: true },
    { key: 'billing.feature.support', included: true },
  ],
};

const PLAN_ICONS = {
  starter: Shield,
  professional: Zap,
  enterprise: Crown,
};

const STATUS_BADGE = {
  active:   { variant: 'success', key: 'billing.status.active' },
  trialing: { variant: 'warning', key: 'billing.status.trial' },
  past_due: { variant: 'down',    key: 'billing.status.pastDue' },
  canceled: { variant: 'pending', key: 'billing.status.canceled' },
};

const TIER_ORDER = ['starter', 'professional', 'enterprise'];

// Same vocabulary the Invoices page maps — one status vocabulary everywhere.
const INVOICE_STATUS_KEYS = {
  paid: 'invoices.status.paid',
  pending: 'invoices.status.pending',
  void: 'invoices.status.void',
  failed: 'invoices.status.failed',
};

function tierIndex(tier) {
  return TIER_ORDER.indexOf(tier);
}

function formatAmount(amount, currency = 'USD') {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency,
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(amount);
}

/* ── Plan tier card (lives in DossierGrid) ── */
function PlanCell({ plan, currentTier, subscriptionStatus, cancelAtPeriodEnd, billingCycle, onAction }) {
  const { t } = useLocale();
  const tier = plan.tier;
  const idx = tierIndex(tier);
  const currentIdx = tierIndex(currentTier);
  const isCurrent = tier === currentTier;
  const isFeatured = tier === 'professional';
  const Icon = PLAN_ICONS[tier] || Shield;
  const features = PLAN_FEATURES[tier] || [];

  let action = null;
  if (!isCurrent && subscriptionStatus !== 'canceled') {
    action = idx > currentIdx
      ? { label: t('billing.upgradeTo', { plan: plan.label }), type: 'upgrade', variant: isFeatured ? 'default' : 'secondary' }
      : { label: t('billing.downgradeTo', { plan: plan.label }), type: 'downgrade', variant: 'secondary' };
  }

  return (
    <DossierCell
      className={cn(
        'relative space-y-5',
        isFeatured && 'border-t-2 border-t-transparent [border-image:linear-gradient(90deg,var(--color-primary),transparent)_1]'
      )}
    >
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Icon className={cn('h-4 w-4', isFeatured ? 'text-primary' : 'text-muted-foreground')} aria-hidden="true" />
          <h3 className="font-mono text-[0.6875rem] font-semibold uppercase tracking-(--tracking-header) text-foreground">
            {plan.label}
          </h3>
        </div>
        {isCurrent && <Badge variant="default">{t('billing.currentPlan')}</Badge>}
      </div>

      <div className="flex items-baseline gap-1">
        <span className="font-mono text-3xl font-medium text-foreground">
          {plan.price === 0 ? t('billing.free') : `$${billingCycle === 'annual' ? plan.annual_price : plan.price}`}
        </span>
        {plan.price > 0 && (
          <span className="font-mono text-[0.6875rem] uppercase tracking-(--tracking-button) text-muted-foreground">
            {billingCycle === 'annual' ? t('billing.perYear') : t('billing.perMonth')}
          </span>
        )}
      </div>

      <ul className="space-y-2.5">
        {features.map((f) => (
          <li key={f.key} className="flex items-center gap-2 text-sm">
            {f.included ? (
              <Check className="h-3.5 w-3.5 shrink-0 text-status-healthy" aria-hidden="true" />
            ) : (
              <Minus className="h-3.5 w-3.5 shrink-0 text-muted-foreground/50" aria-hidden="true" />
            )}
            <span className={f.included ? 'text-foreground' : 'text-muted-foreground/60'}>
              {t(f.key, f.params)}
            </span>
          </li>
        ))}
      </ul>

      {action && (
        <Button
          variant={action.variant}
          className="w-full"
          onClick={() => onAction(tier, action.type)}
          disabled={cancelAtPeriodEnd && action.type === 'downgrade'}
        >
          {action.label}
        </Button>
      )}
    </DossierCell>
  );
}

export const Billing = () => {
  const { workspace, refreshProfile } = useAuth();

  const { t, locale } = useLocale();
  const [modal, setModal] = useState({ open: false, type: null, tier: null });
  const [billingCycle, setBillingCycle] = useState('monthly');
  const [actionLoading, setActionLoading] = useState(false);
  const [actionError, setActionError] = useState('');

  const [cancelLoading, setCancelLoading] = useState(false);
  const [mutationError, setMutationError] = useState('');

  // Namespaced: load errors come from the hook, cancel/reactivate failures
  // from mutationError (they outlive the fetch and must not clear on refetch).
  const ws = currentWs();
  const { data, isPending, error: loadError, refetch: fetchBillingData } = useQuery({
    queryKey: qk.billing(ws),
    queryFn: async () => {
      const [plansRes, currentRes, invoicesRes] = await Promise.all([
        api.billing.plans(),
        api.billing.current(),
        api.billing.invoices({ page: 1, limit: 10 }),
      ]);
      return { plans: plansRes.plans, billing: currentRes.billing, invoices: invoicesRes.invoices || [] };
    },
  });
  const loading = isPending;
  const plans = data?.plans || null;
  const billing = data?.billing || null;
  const invoices = data?.invoices || [];

  const handlePlanAction = (tier, type) => {
    setActionError('');
    setModal({ open: true, type, tier });
  };

  const confirmAction = async () => {
    setActionLoading(true);
    setActionError('');
    try {
      const res = await api.billing.checkout({ target_tier: modal.tier, billing_cycle: billingCycle });

      if (res.checkout_url) {
        if (isCheckoutUrl(res.checkout_url)) {
          window.location.href = res.checkout_url;
        } else {
          toast.error(t('billing.checkoutFailed'));
        }
        return;
      }

      if (res.downgrade_scheduled) {
        setModal({ open: false, type: null, tier: null });
        toast.success(t('billing.downgradeScheduled'), {
          description: t('billing.downgradeAtPeriodEnd'),
        });
        await fetchBillingData();
        await refreshProfile();
      }
    } catch (err) {
      setActionError(err.message || t('billing.somethingWentWrong'));
    } finally {
      setActionLoading(false);
    }
  };

  const [confirmCancel, setConfirmCancel] = useState(false);

  const handleCancel = async () => {
    setConfirmCancel(false);
    setCancelLoading(true);
    try {
      await api.billing.cancel();
      toast.success(t('billing.canceled'), { description: t('billing.canceledBody') });
      await fetchBillingData();
      await refreshProfile();
    } catch (err) {
      setMutationError(err.message || t('billing.cancelFailed'));
    } finally {
      setCancelLoading(false);
    }
  };

  const handleReactivate = async () => {
    setCancelLoading(true);
    try {
      await api.billing.reactivate();
      toast.success(t('billing.reactivated'));
      await fetchBillingData();
      await refreshProfile();
    } catch (err) {
      setMutationError(err.message || t('billing.reactivateFailed'));
    } finally {
      setCancelLoading(false);
    }
  };

  if (loading) {
    return (
      <div className="mx-auto max-w-6xl space-y-6">
        <Skeleton className="h-6 w-48" />
        <Skeleton className="h-3.5 w-72" />
        <Skeleton className="h-16 w-full" />
        <div className="grid grid-cols-1 gap-px md:grid-cols-3">
          {[1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-[480px] w-full" />
          ))}
        </div>
      </div>
    );
  }

  const currentTier = billing?.plan_tier || workspace?.plan_tier || 'starter';
  const status = billing?.subscription_status || workspace?.subscription_status || 'trialing';
  const statusBadge = STATUS_BADGE[status] || STATUS_BADGE.trialing;
  const periodEnd = billing?.current_period_end
    ? formatDate(billing.current_period_end, locale, { month: 'long' })
    : null;
  const pendingDowngrade = billing?.pending_plan_tier;
  const cancelAtPeriodEnd = billing?.cancel_at_period_end;

  const planEntries = plans
    ? TIER_ORDER.map((t) => plans[t]).filter(Boolean)
    : [];

  const modalPlan = modal.tier && plans ? plans[modal.tier] : null;

  const invoiceColumns = [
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
        const map = { paid: 'success', pending: 'warning', void: 'pending', failed: 'down' };
        return <Badge variant={map[inv.status] || 'pending'}>{t(INVOICE_STATUS_KEYS[inv.status] || 'billing.status.current')}</Badge>;
      },
    },
  ];

  return (
    <div className="mx-auto max-w-6xl space-y-8">
      <PageHeader
        kicker={t('billing.kicker')}
        title={t('billing.title')}
        sub={t('billing.subtitle')}
      />

      {(loadError || mutationError) && (
        <Alert variant="destructive">
          <AlertTitle>{t('common.error')}</AlertTitle>
          <AlertDescription>{mutationError || t('billing.loadFailed')}</AlertDescription>
        </Alert>
      )}

      {/* Current subscription — dossier featured card */}
      <Card variant="dossier">
        <CardContent className="p-5">
          <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
            <div className="flex items-center gap-2.5">
              <span className="font-mono text-[0.6875rem] uppercase tracking-(--tracking-badge) text-muted-foreground">{t('common.plan')}</span>
              <span className="text-sm font-medium capitalize text-foreground">{currentTier}</span>
            </div>
            <div className="flex items-center gap-2.5">
              <span className="font-mono text-[0.6875rem] uppercase tracking-(--tracking-badge) text-muted-foreground">{t('common.status')}</span>
              <Badge variant={statusBadge.variant}>{t(statusBadge.key)}</Badge>
            </div>
            <div className="flex items-center gap-2.5">
              <span className="font-mono text-[0.6875rem] uppercase tracking-(--tracking-badge) text-muted-foreground">{t('nav.domains')}</span>
              <span className="font-mono text-sm font-medium text-foreground">
                {billing?.max_domains || workspace?.max_domains}
              </span>
            </div>
            {periodEnd && (
              <div className="flex items-center gap-2.5">
                <span className="font-mono text-[0.6875rem] uppercase tracking-(--tracking-badge) text-muted-foreground">
                  {cancelAtPeriodEnd ? t('billing.cancelsOn') : t('billing.renewsOn')}
                </span>
                <span className="font-mono text-sm font-medium text-foreground">{periodEnd}</span>
              </div>
            )}

            {pendingDowngrade && (
              <Badge variant="warning" className="ms-auto">
                {t('billing.downgradeScheduledTo', { plan: pendingDowngrade })}
              </Badge>
            )}

            {status === 'past_due' && (
              <div className="ms-auto flex items-center gap-2">
                <span className="text-[0.8rem] text-status-down">{t('billing.pastDueHelp')}</span>
                <Button
                  size="sm"
                  onClick={() => handlePlanAction(currentTier, 'upgrade')}
                  disabled={actionLoading}
                >
                  {t('billing.retryPayment')}
                </Button>
              </div>
            )}

            {status === 'active' && currentTier !== 'starter' && (
              <div className="ms-auto">
                {cancelAtPeriodEnd ? (
                  <Button variant="outline" size="sm" onClick={handleReactivate} disabled={cancelLoading}>
                    {cancelLoading ? t('billing.working') : t('billing.reactivateSubscription')}
                  </Button>
                ) : confirmCancel ? (
                  <div className="flex items-center gap-2">
                    <span className="text-[0.8rem] text-muted-foreground">{t('billing.cancelConfirm')}</span>
                    <Button variant="ghost" size="sm" onClick={handleCancel} disabled={cancelLoading} className="hover:text-destructive">
                      {cancelLoading ? t('billing.working') : t('billing.cancelConfirmYes')}
                    </Button>
                    <Button variant="outline" size="sm" onClick={() => setConfirmCancel(false)} disabled={cancelLoading}>
                      {t('common.cancel')}
                    </Button>
                  </div>
                ) : (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setConfirmCancel(true)}
                    disabled={cancelLoading}
                    className="hover:text-destructive"
                  >
                    {t('billing.cancelSubscription')}
                  </Button>
                )}
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Billing cycle toggle — paid plans only */}
      <div className="flex items-center gap-2" role="radiogroup" aria-label={t('billing.cycleToggle')}>
        <button
          type="button"
          role="radio"
          aria-checked={billingCycle === 'monthly'}
          onClick={() => setBillingCycle('monthly')}
          className={`rounded-[2px] px-4 py-2 font-mono text-[0.6875rem] uppercase tracking-(--tracking-button) ${billingCycle === 'monthly' ? 'bg-primary text-primary-foreground' : 'border border-border text-muted-foreground'}`}
        >
          {t('billing.cycleMonthly')}
        </button>
        <button
          type="button"
          role="radio"
          aria-checked={billingCycle === 'annual'}
          onClick={() => setBillingCycle('annual')}
          className={`rounded-[2px] px-4 py-2 font-mono text-[0.6875rem] uppercase tracking-(--tracking-button) ${billingCycle === 'annual' ? 'bg-primary text-primary-foreground' : 'border border-border text-muted-foreground'}`}
        >
          {t('billing.cycleAnnual')}
        </button>
      </div>

      {/* Plan tiers — 3-cell dossier grid */}
      <DossierGrid cols="md:grid-cols-3">
        {planEntries.map((plan) => (
          <PlanCell
            key={plan.tier}
            plan={plan}
            currentTier={currentTier}
            subscriptionStatus={status}
            cancelAtPeriodEnd={cancelAtPeriodEnd}
            billingCycle={billingCycle}
            onAction={handlePlanAction}
          />
        ))}
      </DossierGrid>

      {/* Invoice history */}
      <div className="space-y-4">
        <h2 className="font-display text-2xl font-medium text-foreground">{t('billing.invoiceHistory')}</h2>
        <DataTable
          columns={invoiceColumns}
          rows={invoices}
          loading={false}
          rowKey="id"
          emptyState={{
            title: t('empty.invoices'),
            message: t('billing.emptyInvoicesMessage'),
          }}
        />
        {invoices.length > 0 && (
          <div className="flex justify-center">
            <Link to="/billing/invoices" className="no-underline">
              <Button variant="ghost" size="sm">{t('billing.viewAllInvoices')}</Button>
            </Link>
          </div>
        )}
      </div>

      {/* Upgrade dialog */}
      <Dialog
        open={modal.open && modal.type === 'upgrade'}
        onOpenChange={(v) => !v && setModal({ open: false, type: null, tier: null })}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t('billing.upgradeTo', { plan: modalPlan?.label })}</DialogTitle>
            <DialogDescription>
              {t('billing.upgradeDialogDescription')}
            </DialogDescription>
          </DialogHeader>
          {actionError && (
            <Alert variant="destructive">
              <AlertTitle>{t('common.error')}</AlertTitle>
              <AlertDescription>{actionError}</AlertDescription>
            </Alert>
          )}
          <ul className="space-y-2 text-sm">
            <li className="flex items-center gap-2">
              <Check className="h-3.5 w-3.5 text-status-healthy" aria-hidden="true" />
              <span>{t('billing.upToDomains', { n: modalPlan?.max_domains })}</span>
            </li>
            {modalPlan?.whatsapp_alerts && (
              <li className="flex items-center gap-2">
                <Check className="h-3.5 w-3.5 text-status-healthy" aria-hidden="true" />
                <span>{t('billing.whatsappEnabled')}</span>
              </li>
            )}
            {modalPlan?.pdf_reports && (
              <li className="flex items-center gap-2">
                <Check className="h-3.5 w-3.5 text-status-healthy" aria-hidden="true" />
                <span>{t('billing.pdfEnabled')}</span>
              </li>
            )}
          </ul>
          <p className="text-sm text-muted-foreground">
            {t('billing.chargedImmediately')}
          </p>
          <DialogFooter>
            <Button
              variant="secondary"
              onClick={() => setModal({ open: false, type: null, tier: null })}
              disabled={actionLoading}
            >
              {t('common.cancel')}
            </Button>
            <Button onClick={confirmAction} disabled={actionLoading}>
              {actionLoading ? t('billing.working') : modalPlan ? t('billing.payNow', { amount: (modalPlan.price / (billingCycle === 'annual' ? 12 : 1)).toFixed(0), cycle: billingCycle === 'annual' ? '/yr' : '/mo' }) : t('billing.confirm')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Downgrade dialog */}
      <Dialog
        open={modal.open && modal.type === 'downgrade'}
        onOpenChange={(v) => !v && setModal({ open: false, type: null, tier: null })}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t('billing.downgradeTo', { plan: modalPlan?.label })}</DialogTitle>
            <DialogDescription>
              {t('billing.downgradeDialogDescription', {
                suffix: periodEnd ? ` (${periodEnd})` : '',
              })}
            </DialogDescription>
          </DialogHeader>
          {actionError && (
            <Alert variant="destructive">
              <AlertTitle>{t('common.error')}</AlertTitle>
              <AlertDescription>{actionError}</AlertDescription>
            </Alert>
          )}
          <Alert variant="warning">
            <AlertTitle>{t('billing.whatChanges')}</AlertTitle>
            <AlertDescription>
              <ul className="mt-1 space-y-1">
                <li>{t('billing.domainLimitReduces', { n: modalPlan?.max_domains })}</li>
                {!modalPlan?.whatsapp_alerts && <li>{t('billing.whatsappDisabled')}</li>}
                {!modalPlan?.pdf_reports && <li>{t('billing.pdfDisabled')}</li>}
              </ul>
            </AlertDescription>
          </Alert>
          <p className="text-sm text-muted-foreground">
            {t('billing.keepFeaturesNote')}
          </p>
          <DialogFooter>
            <Button
              variant="secondary"
              onClick={() => setModal({ open: false, type: null, tier: null })}
              disabled={actionLoading}
            >
              {t('common.cancel')}
            </Button>
            <Button variant="destructive" onClick={confirmAction} disabled={actionLoading}>
              {actionLoading ? t('common.working') : t('billing.scheduleDowngrade')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};
