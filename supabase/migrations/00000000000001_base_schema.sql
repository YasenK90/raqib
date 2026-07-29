-- ============================================================================
-- DEFACEMENT & UPTIME MONITORING PLATFORM — SUPABASE SCHEMA (V2)
-- Workspace + Memberships RBAC Model
-- ============================================================================

-- Enable required extensions
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ============================================================================
-- 1. WORKSPACES — Top-level tenant entity (formerly agencies)
-- ============================================================================
CREATE TABLE workspaces (
    id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    auth_user_id    UUID UNIQUE,                                   -- legacy; nullable for multi-user
    name            TEXT NOT NULL,
    email           TEXT NOT NULL UNIQUE,
    logo_url        TEXT,
    whatsapp_number TEXT,                                           -- for emergency alerts
    locale          TEXT NOT NULL DEFAULT 'en' CHECK (locale IN ('en', 'ar')),  -- notification language

    -- Billing state (Tap Payments)
    subscription_status TEXT NOT NULL DEFAULT 'trialing'
        CHECK (subscription_status IN ('trialing', 'active', 'past_due', 'canceled')),
    tap_customer_id     TEXT,
    plan_tier           TEXT NOT NULL DEFAULT 'starter'
        CHECK (plan_tier IN ('starter', 'professional', 'enterprise')),

    -- Billing lifecycle
    trial_ends_at        TIMESTAMPTZ,
    current_period_start TIMESTAMPTZ,
    current_period_end   TIMESTAMPTZ,
    cancel_at_period_end BOOLEAN NOT NULL DEFAULT FALSE,
    pending_plan_tier    TEXT CHECK (pending_plan_tier IN ('starter','professional','enterprise')),

    -- Limits
    max_domains     INT NOT NULL DEFAULT 10,

    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_workspaces_auth_user  ON workspaces (auth_user_id);
CREATE INDEX idx_workspaces_sub_status ON workspaces (subscription_status);
CREATE INDEX idx_workspaces_period_end ON workspaces (current_period_end) WHERE current_period_end IS NOT NULL;
CREATE INDEX idx_workspaces_trial_ends ON workspaces (trial_ends_at)      WHERE trial_ends_at IS NOT NULL;

-- ============================================================================
-- 2. MEMBERSHIPS — Links users to workspaces with roles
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

-- ============================================================================
-- 3. GROUPS — Optional grouping of monitored domains
--    (clients for agencies, departments/environments for in-house teams)
-- ============================================================================
CREATE TABLE groups (
    id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    workspace_id    UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    name            TEXT NOT NULL,
    contact_email   TEXT,
    contact_phone   TEXT,
    notes           TEXT,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_groups_workspace ON groups (workspace_id);

-- ============================================================================
-- 4. DOMAINS — Monitored websites
-- ============================================================================
CREATE TABLE domains (
    id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    group_id        UUID REFERENCES groups(id) ON DELETE SET NULL,
    workspace_id    UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    url             TEXT NOT NULL,
    is_active       BOOLEAN NOT NULL DEFAULT TRUE,
    check_interval  INT NOT NULL DEFAULT 300,
    last_checked_at TIMESTAMPTZ,
    last_status     TEXT DEFAULT 'pending'
        CHECK (last_status IN ('pending', 'healthy', 'down', 'defaced', 'ssl_warning')),
    baseline_hash           TEXT,
    baseline_screenshot_url TEXT,
    baseline_set_at         TIMESTAMPTZ,
    ssl_expiry_at           TIMESTAMPTZ,
    consecutive_failures INT NOT NULL DEFAULT 0,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (workspace_id, url)
);

CREATE INDEX idx_domains_workspace  ON domains (workspace_id);
CREATE INDEX idx_domains_group      ON domains (group_id);
CREATE INDEX idx_domains_active     ON domains (is_active) WHERE is_active = TRUE;
CREATE INDEX idx_domains_next_check ON domains (last_checked_at) WHERE is_active = TRUE;

-- ============================================================================
-- 5. INCIDENT_LOGS
-- ============================================================================
CREATE TABLE incident_logs (
    id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    domain_id       UUID NOT NULL REFERENCES domains(id) ON DELETE CASCADE,
    workspace_id    UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    type            TEXT NOT NULL
        CHECK (type IN ('downtime', 'defacement', 'ssl_expiry', 'ssl_warning')),
    severity        TEXT NOT NULL DEFAULT 'medium'
        CHECK (severity IN ('low', 'medium', 'high', 'critical')),
    details         JSONB NOT NULL DEFAULT '{}',
    screenshot_url  TEXT,
    resolved_at     TIMESTAMPTZ,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_incidents_domain    ON incident_logs (domain_id);
CREATE INDEX idx_incidents_workspace ON incident_logs (workspace_id);
CREATE INDEX idx_incidents_type      ON incident_logs (type);
CREATE INDEX idx_incidents_created   ON incident_logs (created_at DESC);

-- ============================================================================
-- 6. INVOICES
-- ============================================================================
CREATE TABLE invoices (
    id            UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    workspace_id  UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    tap_charge_id TEXT NOT NULL,
    amount        NUMERIC(10,2) NOT NULL,
    currency      TEXT NOT NULL DEFAULT 'USD',
    status        TEXT NOT NULL CHECK (status IN ('paid','failed','refunded')),
    description   TEXT,
    plan_tier     TEXT NOT NULL,
    period_start  TIMESTAMPTZ NOT NULL,
    period_end    TIMESTAMPTZ NOT NULL,
    paid_at       TIMESTAMPTZ,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_invoices_workspace ON invoices (workspace_id);
CREATE INDEX idx_invoices_created   ON invoices (created_at DESC);

-- ============================================================================
-- 7. INVITATIONS
-- ============================================================================
CREATE TABLE invitations (
    id           UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    email        TEXT NOT NULL,
    role         TEXT NOT NULL DEFAULT 'member'
        CHECK (role IN ('admin', 'member')),
    token        TEXT NOT NULL UNIQUE,
    invited_by   UUID NOT NULL,
    expires_at   TIMESTAMPTZ NOT NULL,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (workspace_id, email)
);

CREATE INDEX idx_invitations_workspace ON invitations (workspace_id);
CREATE INDEX idx_invitations_token     ON invitations (token);
CREATE INDEX idx_invitations_expires   ON invitations (expires_at);

-- ============================================================================
-- 8. AUDIT_LOGS
-- ============================================================================
CREATE TABLE audit_logs (
    id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    table_name      TEXT NOT NULL,
    record_id       UUID NOT NULL,
    operation       TEXT NOT NULL CHECK (operation IN ('INSERT', 'UPDATE', 'DELETE')),
    old_data        JSONB,
    new_data        JSONB,
    changed_by      UUID,
    workspace_id    UUID,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_audit_table     ON audit_logs (table_name);
CREATE INDEX idx_audit_record    ON audit_logs (record_id);
CREATE INDEX idx_audit_changed   ON audit_logs (changed_by);
CREATE INDEX idx_audit_workspace ON audit_logs (workspace_id);
CREATE INDEX idx_audit_created   ON audit_logs (created_at DESC);

-- ============================================================================
-- 9. PROFILES — Per-person app preferences
--    user_id references auth.users.id. No FK, matching the convention used by
--    workspaces.auth_user_id and memberships.user_id.
-- ============================================================================
CREATE TABLE profiles (
    user_id    UUID PRIMARY KEY,
    locale     TEXT NOT NULL DEFAULT 'en' CHECK (locale IN ('en', 'ar')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- 10. TRIGGER: Auto-log domain changes
-- ============================================================================
CREATE OR REPLACE FUNCTION log_domain_changes()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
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

CREATE TRIGGER trg_domain_audit
    AFTER INSERT OR UPDATE OR DELETE ON domains
    FOR EACH ROW EXECUTE FUNCTION log_domain_changes();

-- ============================================================================
-- 11. ROW LEVEL SECURITY
-- ============================================================================
ALTER TABLE workspaces ENABLE ROW LEVEL SECURITY;
CREATE POLICY "workspaces_select_member" ON workspaces FOR SELECT
    USING (id IN (SELECT workspace_id FROM memberships WHERE user_id = (select auth.uid())));
CREATE POLICY "workspaces_update_admin" ON workspaces FOR UPDATE
    USING (id IN (SELECT workspace_id FROM memberships WHERE user_id = (select auth.uid()) AND role IN ('owner', 'admin')))
    WITH CHECK (id IN (SELECT workspace_id FROM memberships WHERE user_id = (select auth.uid()) AND role IN ('owner', 'admin')));

ALTER TABLE memberships ENABLE ROW LEVEL SECURITY;
CREATE POLICY "memberships_select_member" ON memberships FOR SELECT
    USING (workspace_id IN (SELECT m.workspace_id FROM memberships m WHERE m.user_id = (select auth.uid())));
CREATE POLICY "memberships_insert_admin" ON memberships FOR INSERT
    WITH CHECK (workspace_id IN (SELECT m.workspace_id FROM memberships m WHERE m.user_id = (select auth.uid()) AND m.role IN ('owner', 'admin')));
CREATE POLICY "memberships_update_admin" ON memberships FOR UPDATE
    USING (workspace_id IN (SELECT m.workspace_id FROM memberships m WHERE m.user_id = (select auth.uid()) AND m.role IN ('owner', 'admin')))
    WITH CHECK (workspace_id IN (SELECT m.workspace_id FROM memberships m WHERE m.user_id = (select auth.uid()) AND m.role IN ('owner', 'admin')));
CREATE POLICY "memberships_delete_owner" ON memberships FOR DELETE
    USING (workspace_id IN (SELECT m.workspace_id FROM memberships m WHERE m.user_id = (select auth.uid()) AND m.role = 'owner'));

ALTER TABLE groups ENABLE ROW LEVEL SECURITY;
CREATE POLICY "groups_select_member" ON groups FOR SELECT
    USING (workspace_id IN (SELECT workspace_id FROM memberships WHERE user_id = (select auth.uid())));
CREATE POLICY "groups_insert_admin" ON groups FOR INSERT
    WITH CHECK (workspace_id IN (SELECT workspace_id FROM memberships WHERE user_id = (select auth.uid()) AND role IN ('owner', 'admin')));
CREATE POLICY "groups_update_admin" ON groups FOR UPDATE
    USING (workspace_id IN (SELECT workspace_id FROM memberships WHERE user_id = (select auth.uid()) AND role IN ('owner', 'admin')))
    WITH CHECK (workspace_id IN (SELECT workspace_id FROM memberships WHERE user_id = (select auth.uid()) AND role IN ('owner', 'admin')));
CREATE POLICY "groups_delete_admin" ON groups FOR DELETE
    USING (workspace_id IN (SELECT workspace_id FROM memberships WHERE user_id = (select auth.uid()) AND role IN ('owner', 'admin')));

ALTER TABLE domains ENABLE ROW LEVEL SECURITY;
CREATE POLICY "domains_select_member" ON domains FOR SELECT
    USING (workspace_id IN (SELECT workspace_id FROM memberships WHERE user_id = (select auth.uid())));
CREATE POLICY "domains_insert_admin" ON domains FOR INSERT
    WITH CHECK (workspace_id IN (SELECT workspace_id FROM memberships WHERE user_id = (select auth.uid()) AND role IN ('owner', 'admin')));
CREATE POLICY "domains_update_admin" ON domains FOR UPDATE
    USING (workspace_id IN (SELECT workspace_id FROM memberships WHERE user_id = (select auth.uid()) AND role IN ('owner', 'admin')))
    WITH CHECK (workspace_id IN (SELECT workspace_id FROM memberships WHERE user_id = (select auth.uid()) AND role IN ('owner', 'admin')));
CREATE POLICY "domains_delete_admin" ON domains FOR DELETE
    USING (workspace_id IN (SELECT workspace_id FROM memberships WHERE user_id = (select auth.uid()) AND role IN ('owner', 'admin')));

ALTER TABLE incident_logs ENABLE ROW LEVEL SECURITY;
CREATE POLICY "incidents_select_member" ON incident_logs FOR SELECT
    USING (workspace_id IN (SELECT workspace_id FROM memberships WHERE user_id = (select auth.uid())));

ALTER TABLE invoices ENABLE ROW LEVEL SECURITY;
CREATE POLICY "invoices_select_member" ON invoices FOR SELECT
    USING (workspace_id IN (SELECT workspace_id FROM memberships WHERE user_id = (select auth.uid())));

ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;
CREATE POLICY "audit_logs_read_member" ON audit_logs FOR SELECT
    USING (
        changed_by = (select auth.uid())
        OR workspace_id IN (SELECT workspace_id FROM memberships WHERE user_id = (select auth.uid()))
    );

ALTER TABLE invitations ENABLE ROW LEVEL SECURITY;
CREATE POLICY "invitations_select_admin" ON invitations FOR SELECT
    USING (workspace_id IN (SELECT workspace_id FROM memberships WHERE user_id = (select auth.uid()) AND role IN ('owner', 'admin')));
CREATE POLICY "invitations_insert_admin" ON invitations FOR INSERT
    WITH CHECK (workspace_id IN (SELECT workspace_id FROM memberships WHERE user_id = (select auth.uid()) AND role IN ('owner', 'admin')));
CREATE POLICY "invitations_delete_admin" ON invitations FOR DELETE
    USING (workspace_id IN (SELECT workspace_id FROM memberships WHERE user_id = (select auth.uid()) AND role IN ('owner', 'admin')));

-- Profiles: a user reads and updates only their own row. No INSERT policy —
-- rows come from handle_new_user(), which is SECURITY DEFINER and bypasses RLS.
ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
CREATE POLICY "profiles_select_own" ON profiles FOR SELECT
    USING (user_id = (select auth.uid()));
CREATE POLICY "profiles_update_own" ON profiles FOR UPDATE
    USING (user_id = (select auth.uid()))
    WITH CHECK (user_id = (select auth.uid()));

-- ============================================================================
-- 12. AUTO-PROVISION WORKSPACE ON SIGNUP
-- ============================================================================
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE new_workspace_id UUID;
BEGIN
  INSERT INTO public.workspaces (auth_user_id, name, email, logo_url, subscription_status, plan_tier, max_domains, trial_ends_at)
  VALUES (
    NEW.id,
    COALESCE(NEW.raw_user_meta_data->>'full_name', 'My Workspace'),
    NEW.email,
    NEW.raw_user_meta_data->>'avatar_url',
    'trialing', 'starter', 10, NOW() + INTERVAL '14 days'
  ) RETURNING id INTO new_workspace_id;
  INSERT INTO public.memberships (workspace_id, user_id, role) VALUES (new_workspace_id, NEW.id, 'owner');
  INSERT INTO public.profiles (user_id) VALUES (NEW.id);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE PROCEDURE public.handle_new_user();

-- Backfill profiles for users created before this table existed. Idempotent.
INSERT INTO public.profiles (user_id)
SELECT id FROM auth.users
ON CONFLICT (user_id) DO NOTHING;

-- ============================================================================
-- 13. AUTO-UPDATE TIMESTAMPS
-- ============================================================================
CREATE OR REPLACE FUNCTION update_updated_at()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN NEW.updated_at = NOW(); RETURN NEW; END;
$$;

CREATE TRIGGER trg_workspaces_updated_at  BEFORE UPDATE ON workspaces  FOR EACH ROW EXECUTE FUNCTION update_updated_at();
CREATE TRIGGER trg_memberships_updated_at BEFORE UPDATE ON memberships FOR EACH ROW EXECUTE FUNCTION update_updated_at();
CREATE TRIGGER trg_groups_updated_at      BEFORE UPDATE ON groups      FOR EACH ROW EXECUTE FUNCTION update_updated_at();
CREATE TRIGGER trg_domains_updated_at     BEFORE UPDATE ON domains     FOR EACH ROW EXECUTE FUNCTION update_updated_at();
CREATE TRIGGER trg_profiles_updated_at    BEFORE UPDATE ON profiles    FOR EACH ROW EXECUTE FUNCTION update_updated_at();
