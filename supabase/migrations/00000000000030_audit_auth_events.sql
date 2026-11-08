-- ============================================================================
-- 30: Audit logs — represent pre-auth events
-- ----------------------------------------------------------------------------
-- The login-lockout audit insert wrote columns that do not exist (action,
-- changes), null into the NOT NULL record_id, and an email string into the
-- UUID changed_by — the failure was swallowed and audit rows were never
-- written outside the domains trigger.
--
-- Pre-auth events (lockouts) have no workspace row and no acting user, so
-- record_id (and the actor) are nullable now; the event details — email, IP,
-- failure count — live in new_data JSONB, and the actor stays an authenticated
-- UUID wherever one exists.
-- ============================================================================

ALTER TABLE public.audit_logs
    ALTER COLUMN record_id DROP NOT NULL;
