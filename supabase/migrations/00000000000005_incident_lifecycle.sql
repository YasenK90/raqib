-- ============================================================================
-- Incident lifecycle & evidence persistence
-- ----------------------------------------------------------------------------
-- Two silent-correctness defects in the incident record, fixed together because
-- both make an incident row claim something untrue.
--
-- 1. LIFECYCLE. `resolved_at` was never written by any code path, and
--    `logIncident` inserted unconditionally with no check for an already-open
--    incident. A domain down for a day produced 288 rows and 288 alert emails,
--    and `GET /api/domains/:id/uptime` read every null `resolved_at` as "still
--    down through now", reporting 0% uptime for every day following any outage.
--    This migration adds explicit lifecycle state and makes "one open incident
--    per (domain, type)" a database invariant rather than an application habit.
--
-- 2. EVIDENCE. Every upload targeted a bucket named `screenshots` that no
--    migration created and the runbook did not provision, and the errors were
--    swallowed, so no screenshot ever persisted. The columns are renamed to
--    `*_path` because they now store storage paths. Signed URLs are generated at
--    read time (they expire, so they cannot be stored) while the API response
--    field keeps the name `screenshot_url` and still carries a URL. Storage stops
--    lying; the wire contract is unchanged. Bucket provisioning lives in
--    `scripts/ensureBuckets.js` rather than here — see section 4 for why.
-- ============================================================================

-- ── 1. Lifecycle columns ────────────────────────────────────────────────────

ALTER TABLE incident_logs
    ADD COLUMN IF NOT EXISTS status           TEXT NOT NULL DEFAULT 'open',
    ADD COLUMN IF NOT EXISTS acknowledged_at  TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS acknowledged_by  UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS resolution       TEXT,
    ADD COLUMN IF NOT EXISTS last_seen_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    ADD COLUMN IF NOT EXISTS occurrence_count INT NOT NULL DEFAULT 1;

-- Reconcile any pre-existing rows before the constraints land. Nothing has been
-- deployed, but seeded dev data sets `resolved_at` directly and would otherwise
-- violate the invariant below.
UPDATE incident_logs
   SET status = 'resolved',
       resolution = COALESCE(resolution, 'recovered')
 WHERE resolved_at IS NOT NULL
   AND status <> 'resolved';

ALTER TABLE incident_logs
    DROP CONSTRAINT IF EXISTS incident_logs_status_check,
    DROP CONSTRAINT IF EXISTS incident_logs_resolution_check,
    DROP CONSTRAINT IF EXISTS incident_logs_resolved_consistency,
    DROP CONSTRAINT IF EXISTS incident_logs_resolution_requires_resolved;

ALTER TABLE incident_logs
    ADD CONSTRAINT incident_logs_status_check
        CHECK (status IN ('open', 'acknowledged', 'resolved')),
    ADD CONSTRAINT incident_logs_resolution_check
        CHECK (resolution IS NULL OR resolution IN ('recovered', 'accepted', 'false_positive')),
    -- status and resolved_at cannot drift: one is the queryable state, the other
    -- is the timestamp the uptime computation walks.
    ADD CONSTRAINT incident_logs_resolved_consistency
        CHECK ((status = 'resolved') = (resolved_at IS NOT NULL)),
    ADD CONSTRAINT incident_logs_resolution_requires_resolved
        CHECK (resolution IS NULL OR status = 'resolved');

COMMENT ON COLUMN incident_logs.status IS
    'open | acknowledged | resolved. acknowledged means an operator has seen it but it is not settled; it suppresses re-notification without closing the record.';
COMMENT ON COLUMN incident_logs.resolution IS
    'recovered (automatic, the condition cleared) | accepted (a person confirmed a legitimate change, baseline reset) | false_positive (detection was wrong, baseline untouched).';
COMMENT ON COLUMN incident_logs.occurrence_count IS
    'Incremented by each repeat detection instead of inserting another row.';

-- ── 2. One open incident per (domain, type) ─────────────────────────────────

-- Collapse any existing duplicates, keeping the newest, so the unique index can
-- be created. `scripts/seed.js` inserts incidents in bulk and will have made
-- some in any dev database.
WITH ranked AS (
    SELECT id,
           ROW_NUMBER() OVER (
               PARTITION BY domain_id, type
               ORDER BY created_at DESC, id DESC
           ) AS rn
      FROM incident_logs
     WHERE status <> 'resolved'
)
UPDATE incident_logs i
   SET status = 'resolved',
       resolved_at = COALESCE(i.resolved_at, i.created_at),
       resolution = 'recovered'
  FROM ranked r
 WHERE i.id = r.id
   AND r.rn > 1;

-- A partial unique index rather than a read-then-insert guard in the worker:
-- MAX_CONCURRENT_CHECKS defaults to 5 and an on-demand check (priority 1) can
-- run against the same domain as a scheduled one, so a check-then-insert races.
-- The index cannot.
DROP INDEX IF EXISTS idx_incidents_one_open;
CREATE UNIQUE INDEX idx_incidents_one_open
    ON incident_logs (domain_id, type)
    WHERE status <> 'resolved';

CREATE INDEX IF NOT EXISTS idx_incidents_status ON incident_logs (status);

-- ── 3. Evidence columns store paths, not URLs ──────────────────────────────

ALTER TABLE incident_logs RENAME COLUMN screenshot_url TO screenshot_path;
ALTER TABLE domains RENAME COLUMN baseline_screenshot_url TO baseline_screenshot_path;

COMMENT ON COLUMN incident_logs.screenshot_path IS
    'Object path within the `incidents` storage bucket. Signed at read time; never a stored URL.';
COMMENT ON COLUMN domains.baseline_screenshot_path IS
    'Object path within the `baselines` storage bucket. Signed at read time; never a stored URL.';

-- ── 4. Storage buckets ─────────────────────────────────────────────────────

-- Deliberately NOT provisioned here. `storage.buckets` has no stable shape to
-- write against: its columns are added by the storage service's own migrations,
-- so `public` / `file_size_limit` / `allowed_mime_types` exist on a current
-- hosted project but not in a local stack running an older storage version — or,
-- as here, one where the storage container is not running at all and only the
-- five base columns (id, name, owner, created_at, updated_at) exist. A migration
-- that INSERTs those columns fails on exactly the environments most likely to be
-- misconfigured.
--
-- Buckets are provisioned by `scripts/ensureBuckets.js` through the Storage API,
-- which is version-independent and idempotent, and the worker verifies they
-- exist at startup so a missing bucket is loud instead of silent. See that
-- script and `docs/DEPLOYMENT.md`.
