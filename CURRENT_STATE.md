# Current State — Defacement Monitor

> Snapshot taken 2026-03-07. Covers multi-tenant agency structure and defacement detection engine.

---

## What's Implemented

### Multi-Tenant Agency Structure

| Area | Status | Notes |
|------|--------|-------|
| Agency table + auto-provisioning | Done | Trigger creates agency on Supabase signup. Includes billing fields (plan_tier, subscription_status, max_domains). |
| Row-Level Security (RLS) | Done | All tables scoped to `agency_id` via `auth.uid()`. Audit logs read-only for tenants. Service role bypasses for worker. |
| Clients CRUD | Done | Full API + frontend. Cascade delete to domains. |
| Domains CRUD | Done | Full API + frontend. Unique constraint per agency. Domain limit enforcement based on plan tier. |
| Incidents list + stats | Done | Paginated, filterable by type/severity/domain. Dashboard stats endpoint (uptime %, breakdown, daily activity). |
| Auth (email/password + Google OAuth) | Done | Signup, login, logout, forgot-password, token refresh, session fingerprinting. |
| Admin panel | Done | Platform-wide stats, agency list, domain list, incident list. Email-based admin role check. |
| Billing (Tap Payments) | Done | Checkout session creation, webhook handler, subscription status updates. |
| Audit logs | Done | Trigger-based immutable log on domain changes. |
| Rate limiting | Done | Redis-backed token bucket (Lua atomic). Strict (5/min) and standard (100/min) presets. |
| Security hardening | Done | Helmet CSP, strict CORS, HSTS, X-Frame-Options, SSRF blacklist. |

### Defacement Detection Engine

| Area | Status | Notes |
|------|--------|-------|
| Scheduled monitoring (cron) | Done | Configurable interval (`*/5 * * * *` default). Concurrency cap (`MAX_CONCURRENT_CHECKS`). |
| HTTP uptime check | Done | HEAD/GET with 15s timeout. |
| Double-tap retry | Done | 30s delay before confirming downtime. Prevents false positives. |
| SSL certificate check | Done | TLS handshake, expiry extraction, configurable warning threshold (14 days). |
| Screenshot capture (Puppeteer) | Done | Headless, 1280x720, blocks media/fonts, shared browser instance, graceful cleanup. |
| Perceptual hashing (C++ addon) | Done | 64-bit average hash, Hamming distance comparison, JS fallback for dev. |
| Defacement detection | Done | Variance threshold (default 40%). Compares current screenshot hash against stored baseline. |
| Incident logging | Done | Types: downtime, defacement, ssl_expiry, ssl_warning. Severity levels. Screenshot uploaded to Supabase Storage. |
| WhatsApp alerts | Done | Meta Cloud API. Sends screenshot + caption with domain, variance, timestamp (Dubai TZ). |
| PDF weekly reports | Done | PDFKit generation, Nodemailer SMTP delivery. White-labeled with agency name. |
| SSRF protection | Done | Comprehensive IPv4/IPv6 blacklist. DNS resolution validation. |

### Frontend

| Area | Status | Notes |
|------|--------|-------|
| Login / Signup / Forgot Password | Done | Email + Google OAuth. |
| Dashboard | Done | Stats cards, recent incidents, activity chart. |
| Domains page | Done | List, add, delete, status badges. |
| Domain detail | Done | Incident history (last 20). |
| Clients page | Done | Full CRUD. |
| Incidents page | Done | Paginated, type/severity filters. |
| Billing page | Done | Tap Payments checkout. |
| Settings page | Done | Agency name, WhatsApp number. |
| Admin pages | Done | Stats, agencies, domains, incidents. |
| Auth context + protected routes | Done | Bearer token injection, route guards. |

### Testing

| Area | Status | Notes |
|------|--------|-------|
| Unit tests | Partial | Auth middleware, rate limiter, SSRF. |
| Integration tests | Partial | Auth flows, domain CRUD, health endpoint. |

---

## What's Missing (Standard MVP Gaps)

### Multi-Tenant / Agency

- **Team members & roles** — ~~No support for multiple users per agency.~~ Invite flow complete: `POST /api/workspaces/:id/invites` (create link), `GET` (list), `DELETE` (revoke), `POST /api/invites/accept` (redeem token). RBAC-gated (owner/admin). 7-day expiry tokens. Frontend UI still needed.
- **Agency onboarding wizard** — No guided setup after signup (add first client, add first domain, configure WhatsApp).
- **Agency branding / white-label portal** — No custom subdomain, logo on dashboard, or client-facing portal.
- **Client login / client portal** — Clients have no self-service access. Agency-only view.
- **Plan enforcement beyond domain count** — No feature gating by tier (e.g., check interval limits, report frequency, alert channels).
- **Usage metering / overage handling** — No tracking of checks consumed, screenshot storage used, or alerts sent.

### Detection Engine

- **Baseline management UI** — ~~No way for agencies to view, approve, or reset the baseline screenshot/hash from the frontend.~~ API complete (`GET /api/baselines/:domainId`, `POST /api/baselines/:domainId/reset`). Workspace + role-gated (owner/admin for reset). Screenshot stored in Supabase Storage. Frontend UI still needed.
- **Manual re-check / on-demand scan** — No button to trigger an immediate check for a specific domain.
- **Content-based detection** — Only visual (perceptual hash). No HTML content diffing, keyword blacklist, or DOM structure comparison.
- **DNS/WHOIS monitoring** — No detection of DNS hijacking or domain expiry.
- **Multi-region checks** — Single-origin monitoring only. No geographic redundancy to reduce false positives.

### Alerts & Notifications

- **In-app notifications** — No notification center or real-time alerts in the dashboard (WebSocket/SSE).
- **Email alerts per-incident** — Email is only used for weekly reports, not per-incident alerts.
- **Alert preferences / escalation rules** — No per-domain or per-severity alert routing. No snooze/acknowledge flow.
- **Slack/Telegram/SMS channels** — WhatsApp only.

### Billing & Subscription

- **Plan management UI** — No upgrade/downgrade flow. No plan comparison page.
- **Invoice history** — No record of past payments visible to the agency.
- **Trial expiry handling** — No enforcement or UI when trial ends.
- **Cancellation flow** — No self-service cancel or downgrade path.

### Reporting & Analytics

- **Historical uptime graphs** — Dashboard shows stats but no time-series charts for uptime over 30/90 days.
- **Exportable reports** — PDF is auto-generated weekly. No on-demand export or CSV download.
- **SLA tracking** — No uptime SLA definition or breach alerting.

### Operations & Reliability

- **Worker health monitoring** — No heartbeat, dead-letter queue, or alerting if the monitor process crashes.
- **Job queue** — Monitoring runs in a single cron loop. No proper job queue (Bull/BullMQ) for retries, backoff, or scaling.
- **Screenshot storage cleanup** — No retention policy or automatic pruning of old screenshots.
- **Database migrations tooling** — Raw SQL schema file, no migration runner (e.g., node-pg-migrate, Flyway).
- **CI/CD pipeline** — No GitHub Actions or deployment automation.
- **Logging / observability** — No structured logging (Pino/Winston) or APM integration.

### Testing

- **Frontend tests** — None. No component tests, no E2E (Playwright/Cypress).
- **Worker/monitor tests** — No tests for the core detection loop, hashing, or alert dispatch.
- **Load/stress tests** — No performance testing for concurrent domain checks.

---

## Summary

The core product loop is complete: agencies sign up → add clients and domains → the worker monitors them on a cron schedule → detects downtime, defacement (visual hash), and SSL issues → logs incidents → sends WhatsApp alerts and weekly PDF reports. Multi-tenant isolation via RLS is solid. Admin panel exists for platform oversight.

The biggest gaps for a shippable MVP are: no team member support (single-user agencies), no baseline management UI, no in-app notifications, no manual re-check, incomplete billing lifecycle (no upgrade/cancel/invoice), and no CI/CD or structured logging. The detection engine works but is visual-only — content-based detection and multi-region checks would strengthen accuracy.
