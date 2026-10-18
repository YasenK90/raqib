-- ============================================================================
-- Migration 003: Agency → Workspace Pivot with RBAC Memberships
-- ============================================================================

BEGIN;

-- ============================================================================
-- 1. Rename agencies → workspaces (table, indexes, constraints, triggers)
-- ============================================================================
ALTER TABLE agencies RENAME TO workspaces;

ALTER INDEX idx_agencies_auth_user  RENAME TO idx_workspaces_auth_user;
ALTER INDEX idx_agencies_sub_status RENAME TO idx_workspaces_sub_status;
ALTER INDEX idx_agencies_period_end RENAME TO idx_workspaces_period_end;
ALTER INDEX idx_agencies_trial_ends RENAME TO idx_workspaces_trial_ends;

-- Rename the updated_at trigger
ALTER TRIGGER trg_agencies_updated_at ON workspaces RENAME TO trg_workspaces_updated_at;

-- ============================================================================
-- 2. Rename agency_id → workspace_id on child tables
-- ============================================================================

-- clients
ALTER TABLE clients RENAME COLUMN agency_id TO workspace_id;
ALTER INDEX idx_clients_agency RENAME TO idx_clients_workspace;

-- domains
ALTER TABLE domains RENAME COLUMN agency_id TO workspace_id;
ALTER INDEX idx_domains_agency RENAME TO idx_domains_workspace;

-- Rename unique constraint on domains(agency_id, url) → domains(workspace_id, url)
ALTER TABLE domains DROP CONSTRAINT domains_agency_id_url_key;
ALTER TABLE domains ADD CONSTRAINT domains_workspace_id_url_key UNIQUE (workspace_id, url);

-- incident_logs
ALTER TABLE incident_logs RENAME COLUMN agency_id TO workspace_id;
ALTER INDEX idx_incidents_agency RENAME TO idx_incidents_workspace;

-- invoices
ALTER TABLE invoices RENAME COLUMN agency_id TO workspace_id;
ALTER INDEX idx_invoices_agency RENAME TO idx_invoices_workspace;

-- ============================================================================
-- 3. Create memberships table
-- ============================================================================
CREATE TABLE memberships (
    id           UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    user_id      UUID NOT NULL,  -- references auth.users.id
    role         TEXT NOT NULL DEFAULT 'member'
        CHECK (role IN ('owner', 'admin', 'member')),
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (workspace_id, user_id)
);

CREATE INDEX idx_memberships_workspace ON memberships (workspace_id);
CREATE INDEX idx_memberships_user      ON memberships (user_id);

-- Auto-update timestamps
CREATE TRIGGER trg_memberships_updated_at
    BEFORE UPDATE ON memberships
    FOR EACH ROW EXECUTE FUNCTION update_updated_at();

-- ============================================================================
-- 4. Backfill: create owner memberships from existing workspaces
-- ============================================================================
INSERT INTO memberships (workspace_id, user_id, role)
SELECT id, auth_user_id, 'owner'
FROM workspaces
WHERE auth_user_id IS NOT NULL;

-- ============================================================================
-- 5. Add workspace_id to audit_logs
-- ============================================================================
ALTER TABLE audit_logs ADD COLUMN workspace_id UUID;

-- ============================================================================
-- 6. Make auth_user_id nullable on workspaces (keep for rollback safety)
-- ============================================================================
ALTER TABLE workspaces ALTER COLUMN auth_user_id DROP NOT NULL;

-- ============================================================================
-- 7. Drop all old RLS policies and create new ones using memberships
-- ============================================================================

-- ── Workspaces ──
DROP POLICY IF EXISTS "agencies_select_own" ON workspaces;
DROP POLICY IF EXISTS "agencies_update_own" ON workspaces;

CREATE POLICY "workspaces_select_member" ON workspaces
    FOR SELECT
    USING (id IN (SELECT workspace_id FROM memberships WHERE user_id = auth.uid()));

CREATE POLICY "workspaces_update_admin" ON workspaces
    FOR UPDATE
    USING (id IN (SELECT workspace_id FROM memberships WHERE user_id = auth.uid() AND role IN ('owner', 'admin')))
    WITH CHECK (id IN (SELECT workspace_id FROM memberships WHERE user_id = auth.uid() AND role IN ('owner', 'admin')));

-- ── Clients ──
DROP POLICY IF EXISTS "clients_select_own" ON clients;
DROP POLICY IF EXISTS "clients_insert_own" ON clients;
DROP POLICY IF EXISTS "clients_update_own" ON clients;
DROP POLICY IF EXISTS "clients_delete_own" ON clients;

CREATE POLICY "clients_select_member" ON clients
    FOR SELECT
    USING (workspace_id IN (SELECT workspace_id FROM memberships WHERE user_id = auth.uid()));

CREATE POLICY "clients_insert_admin" ON clients
    FOR INSERT
    WITH CHECK (workspace_id IN (SELECT workspace_id FROM memberships WHERE user_id = auth.uid() AND role IN ('owner', 'admin')));

CREATE POLICY "clients_update_admin" ON clients
    FOR UPDATE
    USING (workspace_id IN (SELECT workspace_id FROM memberships WHERE user_id = auth.uid() AND role IN ('owner', 'admin')))
    WITH CHECK (workspace_id IN (SELECT workspace_id FROM memberships WHERE user_id = auth.uid() AND role IN ('owner', 'admin')));

CREATE POLICY "clients_delete_admin" ON clients
    FOR DELETE
    USING (workspace_id IN (SELECT workspace_id FROM memberships WHERE user_id = auth.uid() AND role IN ('owner', 'admin')));

-- ── Domains ──
DROP POLICY IF EXISTS "domains_select_own" ON domains;
DROP POLICY IF EXISTS "domains_insert_own" ON domains;
DROP POLICY IF EXISTS "domains_update_own" ON domains;
DROP POLICY IF EXISTS "domains_delete_own" ON domains;

CREATE POLICY "domains_select_member" ON domains
    FOR SELECT
    USING (workspace_id IN (SELECT workspace_id FROM memberships WHERE user_id = auth.uid()));

CREATE POLICY "domains_insert_admin" ON domains
    FOR INSERT
    WITH CHECK (workspace_id IN (SELECT workspace_id FROM memberships WHERE user_id = auth.uid() AND role IN ('owner', 'admin')));

CREATE POLICY "domains_update_admin" ON domains
    FOR UPDATE
    USING (workspace_id IN (SELECT workspace_id FROM memberships WHERE user_id = auth.uid() AND role IN ('owner', 'admin')))
    WITH CHECK (workspace_id IN (SELECT workspace_id FROM memberships WHERE user_id = auth.uid() AND role IN ('owner', 'admin')));

CREATE POLICY "domains_delete_admin" ON domains
    FOR DELETE
    USING (workspace_id IN (SELECT workspace_id FROM memberships WHERE user_id = auth.uid() AND role IN ('owner', 'admin')));

-- ── Incident Logs ──
DROP POLICY IF EXISTS "incidents_select_own" ON incident_logs;

CREATE POLICY "incidents_select_member" ON incident_logs
    FOR SELECT
    USING (workspace_id IN (SELECT workspace_id FROM memberships WHERE user_id = auth.uid()));

-- ── Invoices ──
DROP POLICY IF EXISTS "invoices_select_own" ON invoices;

CREATE POLICY "invoices_select_member" ON invoices
    FOR SELECT
    USING (workspace_id IN (SELECT workspace_id FROM memberships WHERE user_id = auth.uid()));

-- ── Audit Logs ──
DROP POLICY IF EXISTS "audit_logs_read_own" ON audit_logs;

CREATE POLICY "audit_logs_read_member" ON audit_logs
    FOR SELECT
    USING (
        changed_by = auth.uid()
        OR workspace_id IN (SELECT workspace_id FROM memberships WHERE user_id = auth.uid())
    );

-- ── Memberships RLS ──
ALTER TABLE memberships ENABLE ROW LEVEL SECURITY;

CREATE POLICY "memberships_select_member" ON memberships
    FOR SELECT
    USING (workspace_id IN (SELECT m.workspace_id FROM memberships m WHERE m.user_id = auth.uid()));

CREATE POLICY "memberships_insert_admin" ON memberships
    FOR INSERT
    WITH CHECK (workspace_id IN (SELECT m.workspace_id FROM memberships m WHERE m.user_id = auth.uid() AND m.role IN ('owner', 'admin')));

CREATE POLICY "memberships_update_admin" ON memberships
    FOR UPDATE
    USING (workspace_id IN (SELECT m.workspace_id FROM memberships m WHERE m.user_id = auth.uid() AND m.role IN ('owner', 'admin')))
    WITH CHECK (workspace_id IN (SELECT m.workspace_id FROM memberships m WHERE m.user_id = auth.uid() AND m.role IN ('owner', 'admin')));

CREATE POLICY "memberships_delete_owner" ON memberships
    FOR DELETE
    USING (workspace_id IN (SELECT m.workspace_id FROM memberships m WHERE m.user_id = auth.uid() AND m.role = 'owner'));

-- ============================================================================
-- 8. Update handle_new_user() to create workspace + owner membership
-- ============================================================================
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  new_workspace_id UUID;
BEGIN
  INSERT INTO public.workspaces (auth_user_id, name, email, logo_url, subscription_status, plan_tier, max_domains, trial_ends_at)
  VALUES (
    NEW.id,
    COALESCE(NEW.raw_user_meta_data->>'full_name', 'My Workspace'),
    NEW.email,
    NEW.raw_user_meta_data->>'avatar_url',
    'trialing',
    'starter',
    10,
    NOW() + INTERVAL '14 days'
  )
  RETURNING id INTO new_workspace_id;

  INSERT INTO public.memberships (workspace_id, user_id, role)
  VALUES (new_workspace_id, NEW.id, 'owner');

  RETURN NEW;
END;
$$;

-- ============================================================================
-- 9. Update log_domain_changes() to include workspace_id
-- ============================================================================
CREATE OR REPLACE FUNCTION log_domain_changes()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        INSERT INTO audit_logs (table_name, record_id, operation, new_data, changed_by, workspace_id)
        VALUES ('domains', NEW.id, 'INSERT', to_jsonb(NEW), auth.uid(), NEW.workspace_id);
        RETURN NEW;
    ELSIF TG_OP = 'UPDATE' THEN
        INSERT INTO audit_logs (table_name, record_id, operation, old_data, new_data, changed_by, workspace_id)
        VALUES ('domains', NEW.id, 'UPDATE', to_jsonb(OLD), to_jsonb(NEW), auth.uid(), NEW.workspace_id);
        RETURN NEW;
    ELSIF TG_OP = 'DELETE' THEN
        INSERT INTO audit_logs (table_name, record_id, operation, old_data, changed_by, workspace_id)
        VALUES ('domains', OLD.id, 'DELETE', to_jsonb(OLD), auth.uid(), OLD.workspace_id);
        RETURN OLD;
    END IF;
    RETURN NULL;
END;
$$;

COMMIT;
