-- ============================================================================
-- 14: WHOIS monitoring (phase B — domain expiry + registrar/status baseline)
-- ----------------------------------------------------------------------------
-- Completes the hijack-detection pair: phase A watches nameservers, this
-- watches the registration itself. Two signals, two incident types:
--
--   domain_expiry — the domain itself lapsing is the second classic takeover
--                   vector (an expired domain can be re-registered by anyone).
--                   Auto-resolving, like the SSL pair it mirrors.
--   whois_change  — a registrar move or a dropped transfer-lock flag is the
--                   administrative sibling of an NS move. Manual, accept-only,
--                   like dns_change: the record verifiably changed.
--
-- whois_baseline stores { registrar, statuses, expiry, observedAt } per domain;
-- expiry participates in the lapse logic but not in change detection, because
-- it moves on every renewal by design.
-- ============================================================================

ALTER TABLE public.domains
    ADD COLUMN IF NOT EXISTS whois_baseline JSONB;

ALTER TABLE public.incident_logs
    DROP CONSTRAINT IF EXISTS incident_logs_type_check;

ALTER TABLE public.incident_logs
    ADD CONSTRAINT incident_logs_type_check
    CHECK (type IN ('downtime', 'defacement', 'ssl_expiry', 'ssl_warning', 'dns_change',
                    'domain_expiry', 'whois_change'));
