-- ============================================================================
-- 35: Per-phase check timings
-- ----------------------------------------------------------------------------
-- The check pipeline has four measurable phases (HTTP probe, TLS dial, page
-- capture, decode+hash). When profiling is needed — "which phase eats the
-- budget, and where would a native addon pay off" — the answer should come
-- from the data, not a language hunch. Nullable ints: phases that did not
-- run (no TLS on http://, capture skipped when down) stay null.
-- ============================================================================

ALTER TABLE public.check_results
    ADD COLUMN IF NOT EXISTS http_ms INT,
    ADD COLUMN IF NOT EXISTS ssl_ms INT,
    ADD COLUMN IF NOT EXISTS page_ms INT,
    ADD COLUMN IF NOT EXISTS hash_ms INT;
