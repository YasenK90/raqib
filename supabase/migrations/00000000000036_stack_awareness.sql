-- ============================================================================
-- 36: Stack-CVE awareness — stack fingerprinting + advisory storage
-- ----------------------------------------------------------------------------
-- Part 1: domains.stack_baseline — a versioned JSONB document (the
-- dns_baseline pattern) describing the site's software stack, fingerprinted
-- from data the check pipeline already captures: response headers
-- (Server/X-Powered-By), the page's <meta name="generator">, and script
-- paths (wp-content/plugins/<slug>?ver=x.y.z). Zero extra requests.
--
-- Part 2: advisories — the GLOBAL vulnerability table the per-domain stack
-- profiles match against. Populated from the CISA KEV JSON feed (free, no
-- key): known-exploited vulnerabilities only are incident-worthy; NVD/WPScan
-- expansion is future scope. The incident type vocabulary widens with
-- 'vulnerable_stack' (the migration 13/14 drop-and-re-add pattern).
-- ============================================================================

ALTER TABLE public.domains
    ADD COLUMN IF NOT EXISTS stack_baseline JSONB;

CREATE TABLE IF NOT EXISTS public.advisories (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    cve_id       TEXT NOT NULL UNIQUE,
    title        TEXT,
    cvss         NUMERIC(3,1),
    kev          BOOLEAN NOT NULL DEFAULT false,
    products     JSONB NOT NULL DEFAULT '[]'::jsonb,
    source       TEXT NOT NULL DEFAULT 'kev' CHECK (source IN ('kev', 'nvd')),
    published_at TIMESTAMPTZ,
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_advisories_kev ON public.advisories (kev) WHERE kev;

ALTER TABLE public.advisories ENABLE ROW LEVEL SECURITY;

-- Global reference data, service-role written by the feed poller; read by
-- the worker's matcher through the service client. No anon policies.

ALTER TABLE public.incident_logs DROP CONSTRAINT IF EXISTS incident_logs_type_check;
ALTER TABLE public.incident_logs
    ADD CONSTRAINT incident_logs_type_check
    CHECK (type IN (
        'downtime', 'defacement', 'ssl_expiry', 'ssl_warning',
        'dns_change', 'domain_expiry', 'whois_change', 'heartbeat_missed',
        'vulnerable_stack'
    ));
