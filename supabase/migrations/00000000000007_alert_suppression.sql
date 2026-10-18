-- ============================================================================
-- Alert suppression and routing
-- ----------------------------------------------------------------------------
-- Until now every alert fired unconditionally: four direct transport calls
-- scattered through the worker, no preference, no schedule, no way to stay quiet
-- during a planned deploy. That was tolerable while the only detector was a 40%
-- screenshot variance, which effectively never fires by accident. Content
-- detection changes the arithmetic — a routine redeploy scores 5 against a
-- threshold of 6, close enough that a busy site will occasionally cross it with
-- nothing wrong — so the product now needs a way to say "not during this window"
-- and "not for this severity".
--
-- DESIGN NOTE, and it is the important one: suppression stops the *notification*,
-- never the *incident*. The record is always written.
--
-- Skipping incident creation during a maintenance window would corrupt the uptime
-- computation (an unrecorded outage silently becomes uptime), and it would hide
-- from the operator the very thing they scheduled the window to do safely. So an
-- incident raised inside a window is recorded, marked with why it stayed quiet,
-- and left for a human to read at leisure.
-- ============================================================================

-- ── 1. Maintenance windows ──────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS maintenance_windows (
    id           UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    -- NULL means the whole workspace. A window is far more often "we are
    -- deploying everything tonight" than "just this one site".
    domain_id    UUID REFERENCES domains(id) ON DELETE CASCADE,

    reason       TEXT,

    recurrence   TEXT NOT NULL DEFAULT 'once'
        CHECK (recurrence IN ('once', 'daily', 'weekly')),

    -- `once`: an absolute span.
    starts_at    TIMESTAMPTZ,
    ends_at      TIMESTAMPTZ,

    -- `daily` / `weekly`: a local clock range, evaluated in `timezone`. Stored as
    -- local time rather than UTC on purpose — "the 02:00 maintenance slot" means
    -- 02:00 where the operator lives, and must not drift by an hour when the
    -- clocks change.
    start_time   TIME,
    end_time     TIME,
    -- ISO weekday numbers, 1 = Monday .. 7 = Sunday. Only read for `weekly`.
    days_of_week SMALLINT[],

    -- Defaults to the timezone every existing cron in this codebase already uses.
    timezone     TEXT NOT NULL DEFAULT 'Asia/Dubai',

    is_active    BOOLEAN NOT NULL DEFAULT TRUE,
    created_by   UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    -- A window that specifies neither shape can never match, and would look
    -- active in the UI while doing nothing. Reject it at the boundary.
    CONSTRAINT maintenance_windows_shape CHECK (
        (recurrence = 'once'   AND starts_at IS NOT NULL AND ends_at IS NOT NULL)
     OR (recurrence IN ('daily', 'weekly') AND start_time IS NOT NULL AND end_time IS NOT NULL)
    ),
    CONSTRAINT maintenance_windows_span CHECK (
        recurrence <> 'once' OR ends_at > starts_at
    ),
    CONSTRAINT maintenance_windows_weekdays CHECK (
        recurrence <> 'weekly'
     OR (days_of_week IS NOT NULL AND array_length(days_of_week, 1) > 0)
    )
);

CREATE INDEX IF NOT EXISTS idx_maintenance_workspace
    ON maintenance_windows (workspace_id) WHERE is_active = TRUE;
CREATE INDEX IF NOT EXISTS idx_maintenance_domain
    ON maintenance_windows (domain_id) WHERE is_active = TRUE;

COMMENT ON COLUMN maintenance_windows.domain_id IS
    'NULL applies the window to every domain in the workspace.';
COMMENT ON COLUMN maintenance_windows.days_of_week IS
    'ISO weekday numbers, 1 = Monday .. 7 = Sunday. Read only when recurrence = weekly.';

ALTER TABLE maintenance_windows ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS maintenance_select_member ON maintenance_windows;
CREATE POLICY maintenance_select_member ON maintenance_windows FOR SELECT
    USING (workspace_id IN (SELECT public.user_workspace_ids()));

-- Mutation is owner/admin, matching every other schedule-shaped setting. Writes
-- go through the API with an explicit workspace filter, so this policy is
-- defence in depth rather than the only gate.
DROP POLICY IF EXISTS maintenance_write_admin ON maintenance_windows;
CREATE POLICY maintenance_write_admin ON maintenance_windows FOR ALL
    USING (workspace_id IN (SELECT public.user_admin_workspace_ids()))
    WITH CHECK (workspace_id IN (SELECT public.user_admin_workspace_ids()));

DROP TRIGGER IF EXISTS set_maintenance_windows_updated_at ON maintenance_windows;
CREATE TRIGGER set_maintenance_windows_updated_at
    BEFORE UPDATE ON maintenance_windows
    FOR EACH ROW EXECUTE FUNCTION update_updated_at();

-- ── 2. Alert preferences ────────────────────────────────────────────────────

-- JSONB on both levels, domain merged over workspace. A table would model this
-- more strictly, but preferences are read whole on every dispatch and never
-- queried field-by-field, and the set of fields will grow as channels are added
-- (sub-project 3). NULL means "inherit" at the domain level and "use the built-in
-- defaults" at the workspace level, so an untouched install behaves exactly as it
-- did before this migration.
ALTER TABLE workspaces ADD COLUMN IF NOT EXISTS alert_prefs JSONB;
ALTER TABLE domains    ADD COLUMN IF NOT EXISTS alert_prefs JSONB;

COMMENT ON COLUMN workspaces.alert_prefs IS
    'Workspace alert defaults: {email, whatsapp, min_severity, quiet_hours:{start,end,timezone}}. NULL uses the built-in defaults in src/alerts/notificationPolicy.js.';
COMMENT ON COLUMN domains.alert_prefs IS
    'Per-domain override, shallow-merged over the workspace preferences. NULL inherits.';

-- ── 3. What actually happened to the notification ───────────────────────────

ALTER TABLE incident_logs
    ADD COLUMN IF NOT EXISTS notified_at       TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS suppressed_reason TEXT;

COMMENT ON COLUMN incident_logs.notified_at IS
    'When an alert was actually dispatched. NULL with a suppressed_reason means the incident was recorded but deliberately stayed quiet.';
COMMENT ON COLUMN incident_logs.suppressed_reason IS
    'maintenance_window | quiet_hours | below_severity_threshold | channel_disabled | no_channel_configured. Recorded so the UI can explain the silence rather than leaving an operator wondering.';
