-- ============================================================================
-- 20: Status page subscribers
-- ----------------------------------------------------------------------------
-- Visitors opt in to incident notifications for a published status page.
-- v1: email only (WhatsApp subscribe needs number verification — a later
-- phase). Dispatch adds subscribers as extra email recipients with their own
-- status-page-flavored copy.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.status_page_subscribers (
    id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    status_page_id UUID NOT NULL REFERENCES public.status_pages(id) ON DELETE CASCADE,
    email          TEXT NOT NULL,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (status_page_id, email)
);

CREATE INDEX IF NOT EXISTS idx_status_page_subscribers_page
    ON public.status_page_subscribers (status_page_id);

ALTER TABLE public.status_page_subscribers ENABLE ROW LEVEL SECURITY;

-- Subscribers are public data written by the public subscribe endpoint with
-- the service role; no client-facing policies (the anon role cannot read the
-- roster — email addresses of subscribers are not public).
