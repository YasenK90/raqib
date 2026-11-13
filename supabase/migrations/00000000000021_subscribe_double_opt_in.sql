-- ============================================================================
-- 21: Status-page subscribe — double opt-in + unsubscribe
-- ----------------------------------------------------------------------------
-- Public subscribe was single-step: any visitor could point any inbox at
-- status notifications. Double opt-in (confirmation email → confirmed_at)
-- closes the spam vector; an unsubscribe token rides in every status email.
-- Dispatch only includes confirmed, not-unsubscribed rows.
-- ============================================================================

ALTER TABLE public.status_page_subscribers
    ADD COLUMN IF NOT EXISTS confirmed_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS unsubscribe_token TEXT UNIQUE,
    ADD COLUMN IF NOT EXISTS unsubscribed_at TIMESTAMPTZ;

-- Existing rows were never confirmed; they stay dormant until re-subscribed.
