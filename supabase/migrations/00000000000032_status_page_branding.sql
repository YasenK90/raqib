-- ============================================================================
-- 32: Status page branding — white-labeling
-- ----------------------------------------------------------------------------
-- Better Stack ships logo/brand-color/Powered-by-removal on paid tiers; the
-- migration-16 header comment even promised "its own branding (title, logo)"
-- that never landed. A workspace's clients should see the AGENCY's brand, not
-- Sentinel's.
--
-- logo_url is https-only (CSP img-src permits remote images); brand_color is
-- a #hex string applied as a page-scoped CSS variable override. Customer
-- CSS/JS injection is deliberately NOT part of this — it would fight the CSP
-- that guards the whole product.
-- ============================================================================

ALTER TABLE public.status_pages
    ADD COLUMN IF NOT EXISTS logo_url TEXT,
    ADD COLUMN IF NOT EXISTS brand_color TEXT,
    ADD COLUMN IF NOT EXISTS hide_powered_by BOOLEAN NOT NULL DEFAULT false;
