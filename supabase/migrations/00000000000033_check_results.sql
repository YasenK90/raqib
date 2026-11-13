-- ============================================================================
-- 33: Check-outcome time series — the performance-stats foundation
-- ----------------------------------------------------------------------------
-- Until now the worker persisted only latest-state columns on domains; every
-- uptime number was DERIVED from incident rows, which means a day where the
-- worker never ran rendered 100.00% exactly like a clean day, and successful
-- check latency was stored nowhere. This table records one row per terminal
-- check outcome so uptime can be measured (missing coverage = missing, not
-- 100%) and response-time stats exist at all.
--
-- Volume: one row per check at the scheduler ceiling (144k checks/day/region)
-- is ~30-50 MB/day. Swept at 90 days by retention.js (~3-5 GB ceiling).
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.check_results (
    id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    domain_id   UUID NOT NULL REFERENCES public.domains(id) ON DELETE CASCADE,
    region      TEXT,
    status      TEXT NOT NULL CHECK (status IN
        ('healthy', 'down', 'defaced', 'ssl_warning', 'visual_error', 'ssrf_blocked')),
    response_ms INT,
    checked_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_check_results_domain
    ON public.check_results (domain_id, checked_at DESC);

CREATE INDEX IF NOT EXISTS idx_check_results_checked
    ON public.check_results (checked_at);

ALTER TABLE public.check_results ENABLE ROW LEVEL SECURITY;

-- Worker/service-role writes only; client reads go through the product's
-- routes (the projections decide what is public). No anon policies.
