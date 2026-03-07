-- ============================================================================
-- MIGRATION 002: Billing Lifecycle
-- Adds period tracking, trial expiry, cancellation, plan switching, invoices
-- ============================================================================

BEGIN;

-- ============================================================================
-- 1. New columns on agencies
-- ============================================================================
ALTER TABLE agencies
  ADD COLUMN IF NOT EXISTS trial_ends_at        TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS current_period_start TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS current_period_end   TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS cancel_at_period_end BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS pending_plan_tier    TEXT CHECK (pending_plan_tier IN ('starter','professional','enterprise'));

-- Backfill: give existing trialing agencies a 14-day trial window from creation
UPDATE agencies
SET trial_ends_at = created_at + INTERVAL '14 days'
WHERE subscription_status = 'trialing' AND trial_ends_at IS NULL;

-- Backfill: give existing active agencies a billing period (30 days from updated_at)
UPDATE agencies
SET current_period_start = updated_at,
    current_period_end   = updated_at + INTERVAL '30 days'
WHERE subscription_status = 'active'
  AND current_period_start IS NULL;

-- Indexes for cron queries
CREATE INDEX IF NOT EXISTS idx_agencies_period_end   ON agencies (current_period_end)   WHERE current_period_end IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_agencies_trial_ends   ON agencies (trial_ends_at)         WHERE trial_ends_at IS NOT NULL;

-- ============================================================================
-- 2. Update handle_new_user() to set trial_ends_at
-- ============================================================================
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  INSERT INTO public.agencies (auth_user_id, name, email, logo_url, subscription_status, plan_tier, max_domains, trial_ends_at)
  VALUES (
    NEW.id,
    COALESCE(NEW.raw_user_meta_data->>'full_name', 'My Agency'),
    NEW.email,
    NEW.raw_user_meta_data->>'avatar_url',
    'trialing',
    'starter',
    10,
    NOW() + INTERVAL '14 days'
  );
  RETURN NEW;
END;
$$;

-- ============================================================================
-- 3. Invoices table
-- ============================================================================
CREATE TABLE IF NOT EXISTS invoices (
    id            UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    agency_id     UUID NOT NULL REFERENCES agencies(id) ON DELETE CASCADE,
    tap_charge_id TEXT NOT NULL,
    amount        NUMERIC(10,2) NOT NULL,
    currency      TEXT NOT NULL DEFAULT 'USD',
    status        TEXT NOT NULL CHECK (status IN ('paid','failed','refunded')),
    description   TEXT,
    plan_tier     TEXT NOT NULL,
    period_start  TIMESTAMPTZ NOT NULL,
    period_end    TIMESTAMPTZ NOT NULL,
    paid_at       TIMESTAMPTZ,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_invoices_agency  ON invoices (agency_id);
CREATE INDEX IF NOT EXISTS idx_invoices_created ON invoices (created_at DESC);

-- ============================================================================
-- 4. RLS on invoices — agencies can only SELECT their own
-- ============================================================================
ALTER TABLE invoices ENABLE ROW LEVEL SECURITY;

CREATE POLICY "invoices_select_own" ON invoices
    FOR SELECT
    USING (agency_id = (SELECT id FROM agencies WHERE auth_user_id = auth.uid()));

-- No INSERT/UPDATE/DELETE policies for authenticated users — service role only

COMMIT;
