-- ============================================================================
-- 16: Public status pages
-- ----------------------------------------------------------------------------
-- One page per workspace (v1): a public, unauthenticated view of the agency's
-- monitored domains — current status, 30-day uptime per domain, and public-safe
-- incident history. This is the agency's client-facing surface, so it carries
-- its own branding (title, logo) and a slug used in the URL.
--
-- domain_ids = '{}' means "all active domains" (the onboarding-friendly
-- default); a non-empty array pins the page to an explicit selection.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.status_pages (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id UUID NOT NULL UNIQUE REFERENCES public.workspaces(id) ON DELETE CASCADE,
    slug         TEXT NOT NULL UNIQUE,
    title        TEXT NOT NULL DEFAULT '',
    published    BOOLEAN NOT NULL DEFAULT FALSE,
    domain_ids   UUID[] NOT NULL DEFAULT '{}',
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_status_pages_slug ON public.status_pages (slug) WHERE published = TRUE;

ALTER TABLE public.status_pages ENABLE ROW LEVEL SECURITY;

CREATE POLICY "status_pages_select_member" ON public.status_pages
    FOR SELECT USING (
        EXISTS (SELECT 1 FROM public.memberships m
                WHERE m.workspace_id = status_pages.workspace_id
                  AND m.user_id = (select auth.uid()))
    );

CREATE POLICY "status_pages_write_admin" ON public.status_pages
    FOR ALL USING (
        EXISTS (SELECT 1 FROM public.memberships m
                WHERE m.workspace_id = status_pages.workspace_id
                  AND m.user_id = (select auth.uid())
                  AND m.role IN ('owner', 'admin'))
    );
