-- ============================================================================
-- 11: Incident escalation
-- ----------------------------------------------------------------------------
-- The last tracked gap in the alerting story: an incident nobody has
-- acknowledged sat silent forever after its first alert. These columns carry
-- the sweep's state — how many times this incident has re-fired and when it
-- last did — so the cron can re-notify up to a cap and then go quiet.
-- ============================================================================

ALTER TABLE public.incident_logs
    ADD COLUMN IF NOT EXISTS escalation_level INT NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS last_escalated_at TIMESTAMPTZ;

-- The sweep's hot path: open incidents, oldest first.
CREATE INDEX IF NOT EXISTS idx_incidents_open_created
    ON public.incident_logs (status, created_at)
    WHERE status <> 'resolved';
