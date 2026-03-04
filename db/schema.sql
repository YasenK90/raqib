-- ============================================================================
-- DEFACEMENT & UPTIME MONITORING PLATFORM — SUPABASE SCHEMA (V1)
-- Zero-Trust, Tenant-Isolated, Audit-Ready
-- ============================================================================

-- Enable required extensions
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ============================================================================
-- 1. AGENCIES — Top-level tenant entity
-- ============================================================================
CREATE TABLE agencies (
    id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    auth_user_id    UUID NOT NULL UNIQUE,                      -- maps to auth.users.id
    name            TEXT NOT NULL,
    email           TEXT NOT NULL UNIQUE,
    logo_url        TEXT,
    whatsapp_number TEXT,                                       -- for emergency alerts
    
    -- Billing state (Tap Payments)
    subscription_status TEXT NOT NULL DEFAULT 'trialing'
        CHECK (subscription_status IN ('trialing', 'active', 'past_due', 'canceled')),
    tap_customer_id     TEXT,
    plan_tier           TEXT NOT NULL DEFAULT 'starter'
        CHECK (plan_tier IN ('starter', 'professional', 'enterprise')),
    
    -- Limits
    max_domains     INT NOT NULL DEFAULT 10,
    
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_agencies_auth_user  ON agencies (auth_user_id);
CREATE INDEX idx_agencies_sub_status ON agencies (subscription_status);

-- ============================================================================
-- 2. CLIENTS — Agency's clients (end-customers)
-- ============================================================================
CREATE TABLE clients (
    id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    agency_id       UUID NOT NULL REFERENCES agencies(id) ON DELETE CASCADE,
    name            TEXT NOT NULL,
    contact_email   TEXT,
    contact_phone   TEXT,
    notes           TEXT,
    
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_clients_agency ON clients (agency_id);

-- ============================================================================
-- 3. DOMAINS — Monitored websites
-- ============================================================================
CREATE TABLE domains (
    id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    client_id       UUID NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
    agency_id       UUID NOT NULL REFERENCES agencies(id) ON DELETE CASCADE,  -- denormalised for RLS fast-path
    
    url             TEXT NOT NULL,
    is_active       BOOLEAN NOT NULL DEFAULT TRUE,
    check_interval  INT NOT NULL DEFAULT 300,                  -- seconds between checks
    
    -- Monitoring state
    last_checked_at TIMESTAMPTZ,
    last_status     TEXT DEFAULT 'pending'
        CHECK (last_status IN ('pending', 'healthy', 'down', 'defaced', 'ssl_warning')),
    baseline_hash   TEXT,                                      -- perceptual hash of known-good screenshot
    ssl_expiry_at   TIMESTAMPTZ,
    consecutive_failures INT NOT NULL DEFAULT 0,
    
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    
    UNIQUE (agency_id, url)                                    -- prevent duplicate domain per agency
);

CREATE INDEX idx_domains_agency     ON domains (agency_id);
CREATE INDEX idx_domains_client     ON domains (client_id);
CREATE INDEX idx_domains_active     ON domains (is_active) WHERE is_active = TRUE;
CREATE INDEX idx_domains_next_check ON domains (last_checked_at) WHERE is_active = TRUE;

-- ============================================================================
-- 4. INCIDENT_LOGS — Downtime / defacement / SSL events
-- ============================================================================
CREATE TABLE incident_logs (
    id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    domain_id       UUID NOT NULL REFERENCES domains(id) ON DELETE CASCADE,
    agency_id       UUID NOT NULL REFERENCES agencies(id) ON DELETE CASCADE,  -- denormalised for RLS
    
    type            TEXT NOT NULL
        CHECK (type IN ('downtime', 'defacement', 'ssl_expiry', 'ssl_warning')),
    severity        TEXT NOT NULL DEFAULT 'medium'
        CHECK (severity IN ('low', 'medium', 'high', 'critical')),
    
    details         JSONB NOT NULL DEFAULT '{}',               -- flexible payload (status code, diff %, etc.)
    screenshot_url  TEXT,                                      -- S3/Supabase Storage URL
    resolved_at     TIMESTAMPTZ,
    
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_incidents_domain   ON incident_logs (domain_id);
CREATE INDEX idx_incidents_agency   ON incident_logs (agency_id);
CREATE INDEX idx_incidents_type     ON incident_logs (type);
CREATE INDEX idx_incidents_created  ON incident_logs (created_at DESC);

-- ============================================================================
-- 5. AUDIT_LOGS — Immutable change log (read-only for tenants)
-- ============================================================================
CREATE TABLE audit_logs (
    id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    table_name      TEXT NOT NULL,
    record_id       UUID NOT NULL,
    operation       TEXT NOT NULL CHECK (operation IN ('INSERT', 'UPDATE', 'DELETE')),
    old_data        JSONB,
    new_data        JSONB,
    changed_by      UUID,                                      -- auth.uid() at time of change
    
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_audit_table     ON audit_logs (table_name);
CREATE INDEX idx_audit_record    ON audit_logs (record_id);
CREATE INDEX idx_audit_changed   ON audit_logs (changed_by);
CREATE INDEX idx_audit_created   ON audit_logs (created_at DESC);

-- Revoke all mutating permissions on audit_logs from authenticated users
-- Only the trigger (running as SECURITY DEFINER) can insert
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;

CREATE POLICY "audit_logs_read_own" ON audit_logs
    FOR SELECT
    USING (changed_by = auth.uid());

-- No INSERT/UPDATE/DELETE policies for regular users → immutable

-- ============================================================================
-- 6. TRIGGER: Auto-log domain changes to audit_logs
-- ============================================================================
CREATE OR REPLACE FUNCTION log_domain_changes()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        INSERT INTO audit_logs (table_name, record_id, operation, new_data, changed_by)
        VALUES ('domains', NEW.id, 'INSERT', to_jsonb(NEW), auth.uid());
        RETURN NEW;
    ELSIF TG_OP = 'UPDATE' THEN
        INSERT INTO audit_logs (table_name, record_id, operation, old_data, new_data, changed_by)
        VALUES ('domains', NEW.id, 'UPDATE', to_jsonb(OLD), to_jsonb(NEW), auth.uid());
        RETURN NEW;
    ELSIF TG_OP = 'DELETE' THEN
        INSERT INTO audit_logs (table_name, record_id, operation, old_data, changed_by)
        VALUES ('domains', OLD.id, 'DELETE', to_jsonb(OLD), auth.uid());
        RETURN OLD;
    END IF;
    RETURN NULL;
END;
$$;

CREATE TRIGGER trg_domain_audit
    AFTER INSERT OR UPDATE OR DELETE ON domains
    FOR EACH ROW
    EXECUTE FUNCTION log_domain_changes();

-- ============================================================================
-- 7. ROW LEVEL SECURITY — Strict tenant isolation
-- ============================================================================

-- ---------- AGENCIES ----------
ALTER TABLE agencies ENABLE ROW LEVEL SECURITY;

CREATE POLICY "agencies_select_own" ON agencies
    FOR SELECT USING (auth_user_id = auth.uid());

CREATE POLICY "agencies_update_own" ON agencies
    FOR UPDATE USING (auth_user_id = auth.uid())
    WITH CHECK (auth_user_id = auth.uid());

-- Agencies are created during onboarding (service role), no self-insert/delete by default

-- ---------- CLIENTS ----------
ALTER TABLE clients ENABLE ROW LEVEL SECURITY;

CREATE POLICY "clients_select_own" ON clients
    FOR SELECT USING (agency_id = (SELECT id FROM agencies WHERE auth_user_id = auth.uid()));

CREATE POLICY "clients_insert_own" ON clients
    FOR INSERT WITH CHECK (agency_id = (SELECT id FROM agencies WHERE auth_user_id = auth.uid()));

CREATE POLICY "clients_update_own" ON clients
    FOR UPDATE
    USING (agency_id = (SELECT id FROM agencies WHERE auth_user_id = auth.uid()))
    WITH CHECK (agency_id = (SELECT id FROM agencies WHERE auth_user_id = auth.uid()));

CREATE POLICY "clients_delete_own" ON clients
    FOR DELETE USING (agency_id = (SELECT id FROM agencies WHERE auth_user_id = auth.uid()));

-- ---------- DOMAINS ----------
ALTER TABLE domains ENABLE ROW LEVEL SECURITY;

CREATE POLICY "domains_select_own" ON domains
    FOR SELECT USING (agency_id = (SELECT id FROM agencies WHERE auth_user_id = auth.uid()));

CREATE POLICY "domains_insert_own" ON domains
    FOR INSERT WITH CHECK (agency_id = (SELECT id FROM agencies WHERE auth_user_id = auth.uid()));

CREATE POLICY "domains_update_own" ON domains
    FOR UPDATE
    USING (agency_id = (SELECT id FROM agencies WHERE auth_user_id = auth.uid()))
    WITH CHECK (agency_id = (SELECT id FROM agencies WHERE auth_user_id = auth.uid()));

CREATE POLICY "domains_delete_own" ON domains
    FOR DELETE USING (agency_id = (SELECT id FROM agencies WHERE auth_user_id = auth.uid()));

-- ---------- INCIDENT_LOGS ----------
ALTER TABLE incident_logs ENABLE ROW LEVEL SECURITY;

CREATE POLICY "incidents_select_own" ON incident_logs
    FOR SELECT USING (agency_id = (SELECT id FROM agencies WHERE auth_user_id = auth.uid()));

-- Incidents are insert-only from the worker (service role), no tenant INSERT/UPDATE/DELETE

-- ============================================================================
-- 8. AUTO-PROVISION AGENCY ON SIGNUP
-- ============================================================================
-- Automatically create an agency row when a new user signs up (e.g. via Google OAuth)
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  INSERT INTO public.agencies (auth_user_id, name, email, logo_url, subscription_status, plan_tier, max_domains)
  VALUES (
    NEW.id,
    COALESCE(NEW.raw_user_meta_data->>'full_name', 'My Agency'),
    NEW.email,
    NEW.raw_user_meta_data->>'avatar_url',
    'trialing',
    'starter',
    10
  );
  RETURN NEW;
END;
$$;

-- Trigger the function every time a user is created
DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE PROCEDURE public.handle_new_user();

-- ============================================================================
-- 9. AUTO-UPDATE TIMESTAMPS
-- ============================================================================
CREATE OR REPLACE FUNCTION update_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$;

CREATE TRIGGER trg_agencies_updated_at
    BEFORE UPDATE ON agencies
    FOR EACH ROW EXECUTE FUNCTION update_updated_at();

CREATE TRIGGER trg_clients_updated_at
    BEFORE UPDATE ON clients
    FOR EACH ROW EXECUTE FUNCTION update_updated_at();

CREATE TRIGGER trg_domains_updated_at
    BEFORE UPDATE ON domains
    FOR EACH ROW EXECUTE FUNCTION update_updated_at();
