-- ============================================================================
-- 08: Billing integrity
-- ----------------------------------------------------------------------------
-- Two webhook deliveries of the same charge can race the SELECT-then-INSERT
-- idempotency check and double-insert an invoice (and double-reset the billing
-- period). A unique constraint on tap_charge_id is the guarantee the application
-- check cannot be: invoices.tap_charge_id is nullable, so charges never touched
-- by Tap are unaffected.
-- ============================================================================

CREATE UNIQUE INDEX IF NOT EXISTS idx_invoices_tap_charge_id
    ON public.invoices (tap_charge_id)
    WHERE tap_charge_id IS NOT NULL;
