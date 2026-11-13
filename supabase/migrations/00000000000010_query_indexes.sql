-- ============================================================================
-- 10: Composite indexes for the hot list patterns
-- ----------------------------------------------------------------------------
-- Every list endpoint filters workspace_id and orders created_at DESC. The
-- separate single-column indexes force Postgres to pick one and sort the rest;
-- the composites let it seek straight into a workspace's most recent rows.
-- ============================================================================

CREATE INDEX IF NOT EXISTS idx_incidents_workspace_created
    ON public.incident_logs (workspace_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_domains_workspace_created
    ON public.domains (workspace_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_invoices_workspace_created
    ON public.invoices (workspace_id, created_at DESC);
