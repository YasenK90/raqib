-- ============================================================================
-- 13: DNS hijack detection (phase A — nameserver baseline)
-- ----------------------------------------------------------------------------
-- The most common signal of a domain hijack is an authoritative nameserver
-- move: the attacker points the domain at DNS they control, then the A record
-- wherever they like. Monitoring nameservers catches that before any page
-- content changes, and needs no WHOIS dependency.
--
-- dns_baseline stores the observed NS set; migration widens the incident type
-- CHECK for 'dns_change'. One open dns_change incident per domain is already
-- guaranteed by the type-agnostic partial unique index from migration 05.
-- ============================================================================

ALTER TABLE public.domains
    ADD COLUMN IF NOT EXISTS dns_baseline JSONB;

ALTER TABLE public.incident_logs
    DROP CONSTRAINT IF EXISTS incident_logs_type_check;

ALTER TABLE public.incident_logs
    ADD CONSTRAINT incident_logs_type_check
    CHECK (type IN ('downtime', 'defacement', 'ssl_expiry', 'ssl_warning', 'dns_change'));
