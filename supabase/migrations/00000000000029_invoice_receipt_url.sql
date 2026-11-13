-- ============================================================================
-- 29: Invoice receipt URLs
-- ----------------------------------------------------------------------------
-- The Invoices UI renders inv.receipt_url as a Download-receipt link, but the
-- column never existed and nothing ever wrote it — every invoice showed "—".
-- The billing webhook and the renewal cron now persist Tap's receipt URL.
-- ============================================================================

ALTER TABLE public.invoices
    ADD COLUMN IF NOT EXISTS receipt_url TEXT;
