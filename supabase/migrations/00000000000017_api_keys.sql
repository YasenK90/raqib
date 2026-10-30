-- ============================================================================
-- 17: Workspace API keys — the public API's credentials
-- ----------------------------------------------------------------------------
-- Keys follow the invitation pattern (migration 09): the raw key exists only
-- at creation time and in the caller's hands; the table stores sha256(key)
-- plus a display prefix. The `sk_live_` prefix makes a leaked key identifiable
-- as an API credential in logs and secret scanners.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.api_keys (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
    name         TEXT NOT NULL,
    key_hash     TEXT NOT NULL UNIQUE,
    prefix       TEXT NOT NULL,
    last_used_at TIMESTAMPTZ,
    created_by   UUID,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_api_keys_workspace ON public.api_keys (workspace_id);

ALTER TABLE public.api_keys ENABLE ROW LEVEL SECURITY;

CREATE POLICY "api_keys_select_member" ON public.api_keys
    FOR SELECT USING (
        EXISTS (SELECT 1 FROM public.memberships m
                WHERE m.workspace_id = api_keys.workspace_id
                  AND m.user_id = (select auth.uid())
                  AND m.role IN ('owner', 'admin', 'member'))
    );

CREATE POLICY "api_keys_write_admin" ON public.api_keys
    FOR ALL USING (
        EXISTS (SELECT 1 FROM public.memberships m
                WHERE m.workspace_id = api_keys.workspace_id
                  AND m.user_id = (select auth.uid())
                  AND m.role IN ('owner', 'admin'))
    );
