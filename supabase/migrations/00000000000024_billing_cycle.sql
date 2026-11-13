-- ============================================================================
-- 24: Billing cycle — annual plans
-- ----------------------------------------------------------------------------
-- The workspace records which cycle it's on so the renewal cron charges the
-- right amount and extends the right period length. The checkout route sets
-- it at charge creation; the webhook confirms it on capture.
-- ============================================================================

ALTER TABLE public.workspaces
    ADD COLUMN IF NOT EXISTS billing_cycle TEXT NOT NULL DEFAULT 'monthly'
        CHECK (billing_cycle IN ('monthly', 'annual'));
