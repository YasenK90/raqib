-- ============================================================================
-- 27: Durable probe observations — cross-region corroboration
-- ----------------------------------------------------------------------------
-- Each worker region records what it saw (domain, incident type, region,
-- when). The confirmation policy reads the window: a failure observed by
-- REGIONS_CONFIRM_MIN distinct regions inside REGIONS_CONFIRM_WINDOW_MS
-- confirms; one region's network fault stays `suspected` and pages nobody.
--
-- In-memory stores cannot corroborate across hosts — each region's worker
-- process has its own. This table is the shared point (the Supabase DB is
-- the one thing all regions already share). Rows are swept after 30 days
-- (src/worker/retention.js) — the window is minutes; the table only needs
-- crash-recovery depth.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.probe_observations (
    id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    domain_id   UUID NOT NULL REFERENCES public.domains(id) ON DELETE CASCADE,
    type        TEXT NOT NULL,
    region      TEXT NOT NULL,
    observed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_probe_observations_window
    ON public.probe_observations (domain_id, type, observed_at DESC);

ALTER TABLE public.probe_observations ENABLE ROW LEVEL SECURITY;

-- Service-role writes only (the worker); no client-facing policies — an
-- observation is internal monitoring state.
