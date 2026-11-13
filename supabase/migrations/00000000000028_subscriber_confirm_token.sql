-- ============================================================================
-- 28: Subscriber confirmation tokens — actually persist them
-- ----------------------------------------------------------------------------
-- Double opt-in was shipped broken: the confirm token was generated, emailed,
-- and thrown away. The confirm endpoint compared the emailed token's hash
-- against unsubscribe_token — which never matches — so confirmation could
-- never complete and subscribers were permanently dormant.
--
-- The confirm credential now has its own column (sha256 at rest, the same
-- pattern as unsubscribe_token). The confirmation email's link targets a real
-- SPA route that calls the confirm endpoint. Existing dormant rows stay
-- dormant until re-subscribed (the subscribe upsert refreshes both tokens).
-- ============================================================================

ALTER TABLE public.status_page_subscribers
    ADD COLUMN IF NOT EXISTS confirm_token_hash TEXT;
