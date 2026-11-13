-- ============================================================================
-- 26: Status-page subscribers — WhatsApp number (optional second channel)
-- ----------------------------------------------------------------------------
-- A subscriber row is identified by its email (double opt-in via the
-- confirmation email, migration 21). The WhatsApp number is an OPTIONAL
-- extra channel on that same subscription: once the subscription is
-- confirmed, incident copies also go to the number through the
-- Meta-approved template (WHATSAPP_ALERT_TEMPLATE). No WhatsApp-side
-- confirmation — the number was entered by whoever controls the confirmed
-- inbox, and the alert copy carries the page title so a wrong number can be
-- identified and reported.
-- ============================================================================

ALTER TABLE public.status_page_subscribers
    ADD COLUMN IF NOT EXISTS whatsapp_number TEXT;

-- Alerts fan out per (page, confirmed, not-unsubscribed, number-present);
-- this index is the dispatch lookup shape.
CREATE INDEX IF NOT EXISTS idx_status_page_subscribers_page_whatsapp
    ON public.status_page_subscribers (status_page_id)
    WHERE whatsapp_number IS NOT NULL
      AND confirmed_at IS NOT NULL
      AND unsubscribed_at IS NULL;
