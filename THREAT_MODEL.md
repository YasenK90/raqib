# Threat Model — Sentinel

**Revision:** 2026-11-08 (full refresh; the 2026-03-08 original is archived at
`THREAT_MODEL-2026-03.md` — its STRIDE table had drifted in both directions:
items it listed as OPEN were fixed, and none of the surfaces shipped since
(status pages, custom domains, public API, heartbeats, WhatsApp channel,
multi-region) appeared anywhere).

Scope: the multi-tenant monitoring SaaS — Express API + BullMQ worker +
Supabase (Postgres/Auth/RLS/Storage) + React SPA behind Caddy. Out of scope:
the operator's own workstation and the Supabase/ACME/third-party services
themselves.

## 1. Trust boundaries

```
Visitor/Subscriber                Agency operator              API consumer
     │ (public, unauthenticated)        │ (session JWT)               │ (sk_live_ key)
     ▼                                  ▼                             ▼
[ Caddy: TLS, on-demand certs, ask gate ── custom status-page domains ]
     │  /api/*                                    │  everything else
     ▼                                            ▼
[ Express API ]  ── SSE (events.js) ──▶  [ nginx: SPA static ]
     │  service-role
     ▼
[ Supabase: Postgres+RLS / Auth / Storage ]
     ▲
[ BullMQ worker: puppeteer capture, DNS, WHOIS, SSL, billing cron ]
     │ outbound: customer webhooks (signed), WhatsApp/Slack/Telegram/SMTP
```

Ingestion boundaries worth naming: the worker fetches CUSTOMER URLs
(puppeteer + raw HTTP, pinned to pre-resolved IPs); Tap POSTs billing events
(HMAC-gated, raw-body verified); Caddy asks the API which hostnames deserve
certificates.

## 2. Assets

| Asset | Where | Compromise means |
|---|---|---|
| Supabase service-role key | env on API+worker | full DB, all tenants |
| Workspace baselines (screenshots + DOM) | Storage `baselines` | blind/forge the detector |
| Subscriber PII (emails, WhatsApp) | `status_page_subscribers` | spam/phishing list |
| API keys (`sk_live_…`, sha256 at rest) | `api_keys` | tenant's incident stream |
| Channel credentials (Slack/Telegram/webhook URL + secret) | `workspaces` | hijack alert delivery |
| Tap customer ids | `workspaces.tap_customer_id` | billing fraud surface |
| INVITE/HEARTBEAT/CONFIRM/UNSUBSCRIBE tokens | hashed at rest | account/monitor takeover |

## 3. Per-surface analysis

### 3.1 Auth + tenancy
- Sessions are Supabase JWTs verified server-side per request (`auth.js`
  `requireAuth` → `auth.admin.getUser`), RLS-scoped client attached. Logout
  revokes the refresh token server-side. Tenant isolation rides RLS with
  SECURITY DEFINER helper functions (migration 04 killed the recursion).
- **OPEN S-1: single-factor platform admin.** `ADMIN_EMAILS` env membership
  makes email compromise = platform admin. Mitigation path (not shipped):
  DB role + WebAuthn step-up for `/api/admin/*`.
- **OPEN S-2: tokens in localStorage** (`persistSession` supabase-js).
  XSS-readable; mitigated by the strict CSP (`script-src 'self'`, no inline),
  no user HTML is ever rendered. Residual risk accepted; cookie-session
  redesign documented as future work.

### 3.2 Public/unauthenticated surfaces
- Status pages: read-only strict allowlist projections; subscribe/confirm/
  unsubscribe are double-opt-in (migration 28 fixed the confirm-credential
  persistence; the emailed link targets a real SPA route now). Unsubscribe
  links are stateless HMAC signatures over the subscriber id
  (`src/lib/subscribeLinks.js`) — the raw token never leaves the hash.
- Rate limits: `strict` (5/min) on signup/login/forgot-password/invite-accept/
  subscribe/manual-check; `standard` elsewhere; per-key on v1. Redis-down
  degrades to per-process in-process counters (fail-local, never disabled).
  **OPEN R-1: rotating-IP stuffing of one email is unbudgeted by the
  email+IP lockout key** — accepted, lockout is the second layer.
- **CLOSED (was T-x): the Caddy on-demand TLS ask endpoint** (`/public/domain-check`)
  is unauthenticated by design but strict-limited and answers from an indexed
  partial lookup; without the gate it would have been a free certificate
  oracle for the whole IP.
- **OPEN R-2: `/metrics`** is unauthenticated inside the container network and
  never proxied externally (Caddy has no `/metrics` handle). Accepted;
  loopback-only scraping documented in DEPLOYMENT.md.
- **OPEN R-3: SSE stream cap** — 5 concurrent streams per user (events.js);
  a compromised session can hold 5 connections, not 500.

### 3.3 Inbound webhooks (Tap billing)
- HMAC hashstring over ordered fields + raw-body HMAC, timing-safe compare,
  idempotency by `tap_charge_id` unique index, authoritative re-fetch of the
  charge from Tap's API, fail-closed 503 with no secret in production. The
  strongest trust path in the product; raw body is mounted before the JSON
  parser and must stay ahead of it.

### 3.4 Outbound webhooks (alert channel)
- Signed `X-Sentinel-Signature: t=<ts>,v1=HMAC_SHA256(secret, "t.rawBody")`
  (migration 31, `alerts/webhook.js`). Competitive position: Better Stack's
  outgoing webhooks are documented unsigned; Sentry signs without a replay
  window — Sentinel carries both. Secret rotates on URL change, shown once.

### 3.4b Detection surface — stack-CVE awareness

The fingerprinter reads the site's own rendered HTML and response headers —
passive data the check already had, so no new request pattern and no new
SSRF surface. CVE matching runs against the CISA KEV catalog; the feed is a
daily JSON download from CISA (a trusted source), parsed defensively and
upserted by cve_id. Version ranges come from NVD's detail API — the same
trust tier. A malicious feed response could at worst fabricate an advisory
match (a false alarm to agencies) — it cannot exfiltrate or modify tenant
data. KEV-only incidents keep the false-alarm rate near zero.

## 3.5 Worker — the hostile-input process
- SSRF: target URLs resolve through the blocklisted resolver (v4/v6 RFC1918,
  loopback, link-local, CGNAT, TEST-NET, metadata), HTTP/TLS pinned to
  pre-resolved IPs, Puppeteer request-intercepts navigation and sub-resources.
  **OPEN T-1: a small resolve→connect TOCTOU remains inside Chromium** after
  the pinned-IP rewrite was replaced by interception; the window is one
  navigation on a fresh capture. Accepted with monitoring.
- **OPEN T-2: redirects on the raw HTTP uptime check are not re-validated** —
  a 30x to an internal host is not visibly re-pinned. Candidate fix: disable
  redirects in `httpCheck` and follow manually through the resolver.
- Capture hardening: `--no-sandbox` (required in-container) with
  `--js-flags=--max-old-space-size=256`, renderer-process limits, protocol
  timeout, PNG-size caps; every capture runs against the customer's own
  public site — this is the process most exposed to attacker-controlled input.
- **OPEN T-3: Redis is unauthenticated and bound to the compose network**
  (`noeviction`, 256MB). Network-reachable only from inside the host; a
  second region multiplies the network. Mitigation path: `requirepass` +
  private compose network — deployment task.

### 3.6 Multi-region
- Observations persist to `probe_observations` (service-role only, RLS
  deny-all); region routing keeps jobs on their labeled region's queue. A
  second host doubles the unauthenticated-Redis surface and adds a second
  service-role-key holder — see T-3.

### 3.7 Audit
- `audit_logs`: domain DML via trigger (SECURITY DEFINER), login lockouts
  (migration 30 made pre-auth rows representable), read surface
  owner/admin-only (`GET /api/audit-logs`). **OPEN A-1: admin and billing
  state changes are not yet audited** — the rows exist to extend; candidates
  listed in the route TODOs.

## 4. Residual risk register (open items)

| ID | Risk | Status |
|---|---|---|
| S-1 | Single-factor platform admin via ADMIN_EMAILS | open — needs DB role + step-up |
| S-2 | Session JWTs in localStorage | open — accepted w/ strict CSP; cookie redesign is future work |
| T-1 | Chromium resolve→connect TOCTOU | open — accepted, monitored |
| T-2 | HTTP-check redirects not re-validated | **fix next** (disable redirects; follow manually) |
| T-3 | Redis unauthenticated (now ×N hosts) | open — deployment task (`requirepass`) |
| A-1 | Admin/billing changes unaudited | open — extend the audit trigger pattern |
| R-2 | /metrics unauthenticated inside network | accepted — not externally reachable |

Closed since the 2026-03 revision (evidence in git history): billing webhook
HMAC + idempotency + re-fetch (was S-1 in the old table), rate-limiter
fail-open (now fail-local), PATCH-domain SSRF bypass, DNS-rebinding pinning +
Puppeteer interception, missing lockout audit rows, unsigned outbound
webhooks, broken double-opt-in, un-limited public token oracle routes.
