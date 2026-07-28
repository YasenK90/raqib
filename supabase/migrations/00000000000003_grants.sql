-- ============================================================================
-- PostgREST role grants
-- ----------------------------------------------------------------------------
-- The base tables were created without the default privileges Supabase normally
-- assigns, so the API roles (anon / authenticated / service_role) had no
-- SELECT/INSERT/UPDATE/DELETE. service_role bypasses RLS but still needs a
-- table-level GRANT — without this the seed and the app both hit
-- "permission denied for table ...". RLS policies (migration 1) remain the
-- real access control for anon/authenticated.
-- ============================================================================

GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;

GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public
  TO anon, authenticated, service_role;

GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public
  TO anon, authenticated, service_role;

-- Apply the same defaults to any tables/sequences created later.
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES
  TO anon, authenticated, service_role;

ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES
  TO anon, authenticated, service_role;
