-- ============================================================================
-- 25: Status-page custom domains
-- ----------------------------------------------------------------------------
-- A published status page can be served from the agency's own hostname
-- (status.clientname.com). Ownership is proven by DNS: either a CNAME record
-- pointing at the Sentinel app host, or a TXT record
-- (_sentinel-verify.<domain>) carrying the page's verification token.
--
-- TLS is Caddy on-demand: Caddy asks GET /api/public/domain-check?domain=…
-- before issuing a certificate (200 = verified + published).
-- ============================================================================

ALTER TABLE public.status_pages
    ADD COLUMN IF NOT EXISTS custom_domain TEXT UNIQUE,
    ADD COLUMN IF NOT EXISTS custom_domain_verified_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS custom_domain_token TEXT;

CREATE INDEX IF NOT EXISTS idx_status_pages_custom_domain
    ON public.status_pages (custom_domain)
    WHERE custom_domain IS NOT NULL AND custom_domain_verified_at IS NOT NULL;
