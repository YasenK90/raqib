-- ============================================================================
-- Schema invariant checks for the incident lifecycle (migration 5)
-- ----------------------------------------------------------------------------
-- The Jest suite mocks Supabase entirely — there is no real-database harness —
-- so the constraints and the partial unique index added by migration 5 cannot be
-- asserted from `npm test`. This script asserts them directly instead, and is
-- committed so the claim is repeatable rather than a one-off manual check.
--
-- Run against a database with migration 5 applied:
--   docker exec -i supabase_db_sentinel-local \
--     psql -U postgres -d postgres -v ON_ERROR_STOP=1 \
--     -f /path/to/verifyIncidentLifecycle.sql
--
-- Everything happens inside a transaction that is rolled back, so it is safe to
-- run against a database with real data. Each check RAISEs on failure; a clean
-- run prints only the PASS notices.
-- ============================================================================

BEGIN;

DO $$
DECLARE
    v_ws     UUID;
    v_domain UUID;
    v_first  UUID;
    v_err    TEXT;
BEGIN
    -- Borrow any existing workspace/domain so the foreign keys are satisfied.
    SELECT d.workspace_id, d.id INTO v_ws, v_domain FROM domains d LIMIT 1;
    IF v_domain IS NULL THEN
        RAISE EXCEPTION 'No domain rows available — seed the database first (npm run seed)';
    END IF;

    -- Clear the way so the partial unique index is not tripped by real data.
    DELETE FROM incident_logs WHERE domain_id = v_domain;

    -- ── 1. An open incident inserts, and defaults are what we expect ────────
    INSERT INTO incident_logs (domain_id, workspace_id, type, severity, details)
    VALUES (v_domain, v_ws, 'downtime', 'high', '{}')
    RETURNING id INTO v_first;

    PERFORM 1 FROM incident_logs
     WHERE id = v_first AND status = 'open' AND occurrence_count = 1
       AND resolved_at IS NULL AND resolution IS NULL AND last_seen_at IS NOT NULL;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'FAIL: new incident did not default to open/1/unresolved';
    END IF;
    RAISE NOTICE 'PASS: new incident defaults to status=open, occurrence_count=1';

    -- ── 2. The partial unique index rejects a second open incident ──────────
    BEGIN
        INSERT INTO incident_logs (domain_id, workspace_id, type, severity, details)
        VALUES (v_domain, v_ws, 'downtime', 'high', '{}');
        RAISE EXCEPTION 'FAIL: a second open downtime incident was accepted';
    EXCEPTION WHEN unique_violation THEN
        RAISE NOTICE 'PASS: second open incident for (domain, type) rejected';
    END;

    -- ── 3. A different type on the same domain is allowed ───────────────────
    INSERT INTO incident_logs (domain_id, workspace_id, type, severity, details)
    VALUES (v_domain, v_ws, 'ssl_warning', 'medium', '{}');
    RAISE NOTICE 'PASS: a different type on the same domain is allowed';

    -- ── 4. acknowledged still counts as open ────────────────────────────────
    UPDATE incident_logs SET status = 'acknowledged', acknowledged_at = NOW()
     WHERE id = v_first;
    BEGIN
        INSERT INTO incident_logs (domain_id, workspace_id, type, severity, details)
        VALUES (v_domain, v_ws, 'downtime', 'high', '{}');
        RAISE EXCEPTION 'FAIL: acknowledged incident did not block a new one';
    EXCEPTION WHEN unique_violation THEN
        RAISE NOTICE 'PASS: acknowledged incident still blocks a duplicate';
    END;

    -- ── 5. status and resolved_at cannot drift ──────────────────────────────
    BEGIN
        UPDATE incident_logs SET status = 'resolved' WHERE id = v_first;
        RAISE EXCEPTION 'FAIL: status=resolved accepted with a null resolved_at';
    EXCEPTION WHEN check_violation THEN
        RAISE NOTICE 'PASS: status=resolved requires resolved_at';
    END;

    BEGIN
        UPDATE incident_logs SET resolved_at = NOW() WHERE id = v_first;
        RAISE EXCEPTION 'FAIL: resolved_at accepted while status was not resolved';
    EXCEPTION WHEN check_violation THEN
        RAISE NOTICE 'PASS: resolved_at requires status=resolved';
    END;

    -- ── 6. resolution requires a resolved incident, and is whitelisted ──────
    BEGIN
        UPDATE incident_logs SET resolution = 'recovered' WHERE id = v_first;
        RAISE EXCEPTION 'FAIL: resolution accepted on an unresolved incident';
    EXCEPTION WHEN check_violation THEN
        RAISE NOTICE 'PASS: resolution requires status=resolved';
    END;

    BEGIN
        UPDATE incident_logs
           SET status = 'resolved', resolved_at = NOW(), resolution = 'nonsense'
         WHERE id = v_first;
        RAISE EXCEPTION 'FAIL: an unknown resolution value was accepted';
    EXCEPTION WHEN check_violation THEN
        RAISE NOTICE 'PASS: resolution values are whitelisted';
    END;

    -- ── 7. Resolving frees the slot for a new incident ──────────────────────
    UPDATE incident_logs
       SET status = 'resolved', resolved_at = NOW(), resolution = 'recovered'
     WHERE id = v_first;

    INSERT INTO incident_logs (domain_id, workspace_id, type, severity, details)
    VALUES (v_domain, v_ws, 'downtime', 'high', '{}');
    RAISE NOTICE 'PASS: a recurrence after resolution opens a new incident';

    -- ── 8. status values are whitelisted ────────────────────────────────────
    BEGIN
        UPDATE incident_logs SET status = 'zombie' WHERE id = v_first;
        RAISE EXCEPTION 'FAIL: an unknown status value was accepted';
    EXCEPTION WHEN check_violation THEN
        RAISE NOTICE 'PASS: status values are whitelisted';
    END;

    RAISE NOTICE '--- all incident lifecycle invariants hold ---';
EXCEPTION WHEN OTHERS THEN
    v_err := SQLERRM;
    RAISE;
END $$;

ROLLBACK;
