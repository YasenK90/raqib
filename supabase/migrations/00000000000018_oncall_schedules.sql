-- ============================================================================
-- 18: On-call schedules — WHO receives the escalation, rotating weekly
-- ----------------------------------------------------------------------------
-- v1 scope: ONE schedule per workspace, weekly rotation among workspace
-- members. The escalation sweep (and new-incident dispatch for workspaces
-- with a schedule) resolves the current on-duty member and routes to their
-- personal channels: email (auth user email) and WhatsApp (new
-- profiles.whatsapp_number — a per-person number, unlike the workspace's
-- shared one). Acks still suppress; maintenance windows still outrank.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.oncall_schedules (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id UUID NOT NULL UNIQUE REFERENCES public.workspaces(id) ON DELETE CASCADE,
    enabled      BOOLEAN NOT NULL DEFAULT TRUE,
    -- [{ user_id, email, whatsapp_number }] — denormalized from memberships +
    -- profiles at save time so rotation needs no joins at 3 AM.
    members      JSONB NOT NULL DEFAULT '[]',
    starts_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.oncall_schedules ENABLE ROW LEVEL SECURITY;

CREATE POLICY "oncall_select_member" ON public.oncall_schedules
    FOR SELECT USING (
        EXISTS (SELECT 1 FROM public.memberships m
                WHERE m.workspace_id = oncall_schedules.workspace_id
                  AND m.user_id = (select auth.uid()))
    );

CREATE POLICY "oncall_write_admin" ON public.oncall_schedules
    FOR ALL USING (
        EXISTS (SELECT 1 FROM public.memberships m
                WHERE m.workspace_id = oncall_schedules.workspace_id
                  AND m.user_id = (select auth.uid())
                  AND m.role IN ('owner', 'admin'))
    );

-- Per-person WhatsApp number for on-call routing.
ALTER TABLE public.profiles
    ADD COLUMN IF NOT EXISTS whatsapp_number TEXT;
