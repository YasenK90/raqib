-- ============================================================================
-- 34: Per-item notification read state
-- ----------------------------------------------------------------------------
-- The workspace-level notification_read_at watermark marks EVERYTHING read
-- the instant the bell opens — no per-item state could exist. This join table
-- gives each user a per-incident read mark: the bell renders unread items
 distinctly, clicking one marks that one, and the mark-all button keeps the
-- watermark as its fast path.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.notification_reads (
    user_id     UUID NOT NULL,
    incident_id UUID NOT NULL REFERENCES public.incident_logs(id) ON DELETE CASCADE,
    read_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (user_id, incident_id)
);

CREATE INDEX IF NOT EXISTS idx_notification_reads_user
    ON public.notification_reads (user_id, read_at DESC);

ALTER TABLE public.notification_reads ENABLE ROW LEVEL SECURITY;

CREATE POLICY notification_reads_own_row ON public.notification_reads
    FOR ALL TO authenticated
    USING (auth.uid() = user_id)
    WITH CHECK (auth.uid() = user_id);
