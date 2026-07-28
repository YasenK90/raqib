-- ============================================================================
-- Fix RLS infinite recursion on memberships (and the cascade to every table)
-- ----------------------------------------------------------------------------
-- `memberships_select_member` referenced `memberships` inside its own USING
-- clause, so any authenticated-role SELECT on memberships re-evaluated the same
-- policy forever ("infinite recursion detected in policy for relation
-- memberships"). Every other table's policies subquery `memberships` too, so the
-- recursion propagated to domains / groups / incidents / invoices / etc. and
-- broke all tenant-scoped reads through the user (anon-key + JWT) client.
--
-- Fix: a SECURITY DEFINER helper that reads memberships with RLS bypassed and
-- returns the caller's workspace ids. Policies call the helper instead of
-- subquerying memberships directly, which removes the self-reference. The
-- helper is the single source of truth for "which workspaces is this user in".
-- ============================================================================

CREATE OR REPLACE FUNCTION public.user_workspace_ids()
RETURNS SETOF uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT workspace_id FROM public.memberships WHERE user_id = auth.uid();
$$;

-- Admin/owner workspaces (for INSERT/UPDATE/DELETE checks).
CREATE OR REPLACE FUNCTION public.user_admin_workspace_ids()
RETURNS SETOF uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT workspace_id FROM public.memberships
    WHERE user_id = auth.uid() AND role IN ('owner', 'admin');
$$;

CREATE OR REPLACE FUNCTION public.user_owner_workspace_ids()
RETURNS SETOF uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT workspace_id FROM public.memberships
    WHERE user_id = auth.uid() AND role = 'owner';
$$;

GRANT EXECUTE ON FUNCTION public.user_workspace_ids()        TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.user_admin_workspace_ids()  TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.user_owner_workspace_ids()  TO anon, authenticated, service_role;

-- ── memberships: break the self-reference ──────────────────────────────────
DROP POLICY IF EXISTS memberships_select_member ON memberships;
DROP POLICY IF EXISTS memberships_insert_admin  ON memberships;
DROP POLICY IF EXISTS memberships_update_admin  ON memberships;
DROP POLICY IF EXISTS memberships_delete_owner  ON memberships;

CREATE POLICY memberships_select_member ON memberships FOR SELECT
    USING (workspace_id IN (SELECT public.user_workspace_ids()));
CREATE POLICY memberships_insert_admin ON memberships FOR INSERT
    WITH CHECK (workspace_id IN (SELECT public.user_admin_workspace_ids()));
CREATE POLICY memberships_update_admin ON memberships FOR UPDATE
    USING (workspace_id IN (SELECT public.user_admin_workspace_ids()))
    WITH CHECK (workspace_id IN (SELECT public.user_admin_workspace_ids()));
CREATE POLICY memberships_delete_owner ON memberships FOR DELETE
    USING (workspace_id IN (SELECT public.user_owner_workspace_ids()));

-- ── workspaces ──────────────────────────────────────────────────────────────
DROP POLICY IF EXISTS workspaces_select_member ON workspaces;
DROP POLICY IF EXISTS workspaces_update_admin  ON workspaces;
CREATE POLICY workspaces_select_member ON workspaces FOR SELECT
    USING (id IN (SELECT public.user_workspace_ids()));
CREATE POLICY workspaces_update_admin ON workspaces FOR UPDATE
    USING (id IN (SELECT public.user_admin_workspace_ids()))
    WITH CHECK (id IN (SELECT public.user_admin_workspace_ids()));

-- ── groups ────────────────────────────────────────────────────────────────
DROP POLICY IF EXISTS groups_select_member ON groups;
DROP POLICY IF EXISTS groups_insert_admin  ON groups;
DROP POLICY IF EXISTS groups_update_admin  ON groups;
DROP POLICY IF EXISTS groups_delete_admin  ON groups;
CREATE POLICY groups_select_member ON groups FOR SELECT
    USING (workspace_id IN (SELECT public.user_workspace_ids()));
CREATE POLICY groups_insert_admin ON groups FOR INSERT
    WITH CHECK (workspace_id IN (SELECT public.user_admin_workspace_ids()));
CREATE POLICY groups_update_admin ON groups FOR UPDATE
    USING (workspace_id IN (SELECT public.user_admin_workspace_ids()))
    WITH CHECK (workspace_id IN (SELECT public.user_admin_workspace_ids()));
CREATE POLICY groups_delete_admin ON groups FOR DELETE
    USING (workspace_id IN (SELECT public.user_admin_workspace_ids()));

-- ── domains ───────────────────────────────────────────────────────────────
DROP POLICY IF EXISTS domains_select_member ON domains;
DROP POLICY IF EXISTS domains_insert_admin  ON domains;
DROP POLICY IF EXISTS domains_update_admin  ON domains;
DROP POLICY IF EXISTS domains_delete_admin  ON domains;
CREATE POLICY domains_select_member ON domains FOR SELECT
    USING (workspace_id IN (SELECT public.user_workspace_ids()));
CREATE POLICY domains_insert_admin ON domains FOR INSERT
    WITH CHECK (workspace_id IN (SELECT public.user_admin_workspace_ids()));
CREATE POLICY domains_update_admin ON domains FOR UPDATE
    USING (workspace_id IN (SELECT public.user_admin_workspace_ids()))
    WITH CHECK (workspace_id IN (SELECT public.user_admin_workspace_ids()));
CREATE POLICY domains_delete_admin ON domains FOR DELETE
    USING (workspace_id IN (SELECT public.user_admin_workspace_ids()));

-- ── incident_logs ─────────────────────────────────────────────────────────
DROP POLICY IF EXISTS incidents_select_member ON incident_logs;
CREATE POLICY incidents_select_member ON incident_logs FOR SELECT
    USING (workspace_id IN (SELECT public.user_workspace_ids()));

-- ── invoices ──────────────────────────────────────────────────────────────
DROP POLICY IF EXISTS invoices_select_member ON invoices;
CREATE POLICY invoices_select_member ON invoices FOR SELECT
    USING (workspace_id IN (SELECT public.user_workspace_ids()));

-- ── audit_logs ──────────────────────────────────────────────────────────────
DROP POLICY IF EXISTS audit_logs_read_member ON audit_logs;
CREATE POLICY audit_logs_read_member ON audit_logs FOR SELECT
    USING (changed_by = auth.uid()
           OR workspace_id IN (SELECT public.user_workspace_ids()));

-- ── invitations ───────────────────────────────────────────────────────────
DROP POLICY IF EXISTS invitations_select_admin ON invitations;
DROP POLICY IF EXISTS invitations_insert_admin ON invitations;
DROP POLICY IF EXISTS invitations_update_admin ON invitations;
DROP POLICY IF EXISTS invitations_delete_admin ON invitations;
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_tables WHERE tablename = 'invitations') THEN
        EXECUTE 'CREATE POLICY invitations_select_admin ON invitations FOR SELECT
            USING (workspace_id IN (SELECT public.user_admin_workspace_ids()))';
        EXECUTE 'CREATE POLICY invitations_insert_admin ON invitations FOR INSERT
            WITH CHECK (workspace_id IN (SELECT public.user_admin_workspace_ids()))';
        EXECUTE 'CREATE POLICY invitations_update_admin ON invitations FOR UPDATE
            USING (workspace_id IN (SELECT public.user_admin_workspace_ids()))
            WITH CHECK (workspace_id IN (SELECT public.user_admin_workspace_ids()))';
        EXECUTE 'CREATE POLICY invitations_delete_admin ON invitations FOR DELETE
            USING (workspace_id IN (SELECT public.user_admin_workspace_ids()))';
    END IF;
END $$;
