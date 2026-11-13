-- ============================================================================
-- 19: Customer heartbeats (cron monitoring)
-- ----------------------------------------------------------------------------
-- The customer's scheduled jobs ping a token URL on every successful run; when
-- pings stop arriving past the grace period, an incident opens. Same lifecycle
-- family as SSL/domain expiry: observable, auto-resolving on the next ping.
--
-- Token handling follows migration 09 (sha256 at rest, raw token only in the
-- URL the customer copies).
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.heartbeats (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
    name         TEXT NOT NULL,
    token_hash   TEXT NOT NULL UNIQUE,
    prefix       TEXT NOT NULL,
    period_s     INT NOT NULL DEFAULT 3600 CHECK (period_s >= 60),
    grace_s      INT NOT NULL DEFAULT 600,
    last_ping_at TIMESTAMPTZ,
    is_active    BOOLEAN NOT NULL DEFAULT TRUE,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_heartbeats_workspace ON public.heartbeats (workspace_id);
CREATE INDEX IF NOT EXISTS idx_heartbeats_active ON public.heartbeats (is_active) WHERE is_active = TRUE;

ALTER TABLE public.heartbeats ENABLE ROW LEVEL SECURITY;

CREATE POLICY "heartbeats_select_member" ON public.heartbeats
    FOR SELECT USING (
        EXISTS (SELECT 1 FROM public.memberships m
                WHERE m.workspace_id = heartbeats.workspace_id
                  AND m.user_id = (select auth.uid()))
    );

CREATE POLICY "heartbeats_write_admin" ON public.heartbeats
    FOR ALL USING (
        EXISTS (SELECT 1 FROM public.memberships m
                WHERE m.workspace_id = heartbeats.workspace_id
                  AND m.user_id = (select auth.uid())
                  AND m.role IN ('owner', 'admin'))
    );

ALTER TABLE public.incident_logs
    DROP CONSTRAINT IF EXISTS incident_logs_type_check;

ALTER TABLE public.incident_logs
    ADD CONSTRAINT incident_logs_type_check
    CHECK (type IN ('downtime', 'defacement', 'ssl_expiry', 'ssl_warning', 'dns_change',
                    'domain_expiry', 'whois_change', 'heartbeat_missed'));
