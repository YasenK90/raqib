# Current State — Sentinel (Defacement & Uptime Monitor)

> Snapshot updated **2026-10-28**. (The 2026-10-18 snapshot and every dated
> section below are kept as history; this block is the live state.)
>
> **Backend:** 53 endpoints across 11 route files, 0 stubs/TODOs. Lint clean.
> Fully localised (en/ar) API surface and alerts — including the five detector
> types and four alert channels (email, WhatsApp, Slack, Telegram). **401/401
> tests pass across 34 suites.** Migrations 01–14 are canonical; 08–14 ship
> with their code and must be applied together with it.
>
> **Frontend:** the dossier design language now ships both a dark register
> (default) and a light one, 20 routes all route-split, full en/ar i18n with
> RTL (612 catalog keys each). Build and lint pass. **100/100 tests pass
> across 22 suites**, including behavioural coverage for Domains, Incidents,
> Billing, Team, AdminWorkspaces and the redirect/checkout guards.
>
> **Detection:** visual hash + DOM content + nameserver baseline + WHOIS
> (expiry, registrar, lock status) — five incident types over four channels,
> with escalation, alert suppression, and evidence retention. Worker-owned
> crons: scheduler, escalation sweep, screenshot retention, DNS monitor,
> WHOIS monitor.
>
> **Infra:** Docker Compose (redis + api + worker + frontend + caddy), Caddy
> compresses the API path, nginx hardens the SPA (nosniff/frame/referrer,
> no-cache on index.html). API CSP is strict (`scriptSrc 'self'`, no
> exceptions — the theme boot is a same-origin file). The SPA's own CSP is
> still open: it belongs on nginx/Caddy and needs an `img-src` story for
> signed screenshot URLs — the one known infra follow-up.
>
> **Deployment:** not provisioned. Runbook at [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md).
> **Top blocker:** the `service_role` key that was committed in `.env.example`
> must be rotated before launch — git history still holds the value and that
> key bypasses RLS entirely. See P0 below.

---

## Feature Inventory

### Multi-tenant workspaces

| Area | Status | Notes |
|---|---|---|
| Workspaces | Done | Auto-provisioned by DB trigger on Supabase signup. Billing fields, plan tier, trial tracking, `locale`. |
| Memberships RBAC | Done | owner/admin/member. All RLS policies read `memberships`. |
| Workspace switcher | Done | `GET /api/auth/workspaces`; `X-Workspace-Id` header injection, localStorage persistence. |
| Team invitations | Done | Create/list/revoke/accept. 64-char crypto token, 7-day expiry, email-match enforcement, owner/admin gated (admins may only invite members). `/team` page + `/invite?token=` accept flow. |
| Groups (domain grouping) | Done | Formerly "clients". Renamed end-to-end (table, API, UI). Grouping is **optional** — `domains.group_id` is nullable, `ON DELETE SET NULL`, so deleting a group no longer cascades away domains. |
| Domains CRUD | Done | Unique per workspace. Plan-based domain limits + check-interval enforcement. |
| On-demand check | Done | `POST /api/domains/:id/check` — SSRF-validated, priority-1 BullMQ job, 202 + job id. |
| Incidents + stats | Done | Paginated/filterable list; overview stats (uptime %, breakdown, `activityByDay`). |
| Per-domain uptime history | Done | `GET /api/domains/:id/uptime` — 30-day daily aggregation from `incident_logs`, handles multi-day and unresolved incidents. Rendered as a Recharts chart on the domain page. |
| Baseline management | Done | View (any member) + reset (owner/admin). Screenshot to Supabase Storage. Auto-baseline on first check. **Both baselines move together**: `approveCurrentState()` in `src/worker/baseline.js` captures once and writes `baseline_hash`, `baseline_screenshot_path`, `baseline_content` and their timestamps in a single UPDATE. Reset and incident-accept both route through it, because writing one without the other means an operator accepts a change and the next check re-flags it. |
| Auth | Done | Email/password + Google OAuth, forgot-password, refresh. Bearer tokens. `?redirect=` preserved through the invite flow. |
| Per-user profile prefs | Done | `profiles` table + `PATCH /api/auth/profile` — currently carries `locale` only. |
| Admin panel | Done | Platform stats, workspace list/detail/edit, all-domains, all-incidents. Email allowlist via `ADMIN_EMAILS`. |
| Audit logs | Done | Trigger-based immutable log on domain changes, workspace-scoped. |
| Rate limiting | Done | Redis token bucket (atomic Lua) with in-memory fallback. Strict 5/min on auth/billing/invites/checks, standard 100/min elsewhere. |
| Security headers | Done | Helmet CSP, strict CORS, HSTS, COEP/COOP/CORP, X-Frame-Options, SSRF blacklist. |
| Notification feed API | Done | `GET /api/notifications` + `PUT /api/notifications/read`. Consumed by the sidebar/topbar notification bell (unread dot, 60s poll, optimistic mark-as-read on open). |

### Detection engine

| Area | Status | Notes |
|---|---|---|
| BullMQ queue | Done | `domain-checks`, 2 retries, 5s backoff, completed/failed cleanup policies. |
| Scheduler | Done | `*/5 * * * *` (`MONITOR_CRON`), filters to `trialing`/`active` workspaces, priority 1 for prior failures, runs once on boot. |
| HTTP uptime check | Done | GET, 15s timeout, double-tap retry (30s) before confirming downtime. |
| SSL check | Done | TLS handshake, expiry extraction, 14-day warning. |
| Screenshot capture | Done | Puppeteer headless 1280×720, blocks media/fonts, shared browser, graceful cleanup. **One navigation now yields screenshot, post-JS HTML, final URL and a structured DOM observation** — the dead `captureHtml`, which loaded every page a second time just to read its markup, is gone. |
| Perceptual hashing | Done | C++ addon (64-bit average hash, Hamming distance) with JS fallback. |
| Visual defacement detection | Done | Variance threshold (default 40%) against stored baseline hash. |
| Content defacement detection | Done | Fingerprints the post-JS DOM (`src/worker/content.js`) — normalised visible text, tag skeleton, script/iframe hosts, form actions, canonical, robots, hidden/external link counts, final URL — stored in `domains.baseline_content` as a versioned JSONB document. Catches what a screenshot cannot: a single injected line of text, and injections that are invisible by construction. Comparison emits 15 named signal codes, recorded in `incident_logs.details.signals`. Fires the existing `defacement` type, so dedup, alert gating and accept/false-positive resolution all apply unchanged. |
| Detection precision | Done | `src/worker/contentPolicy.js` scores signals by confidence (low 1 / medium 3 / high 6, alert at 6, critical at 9). Structural findings — hidden link block, redirect target changed, off-site form action, iframe from an unseen host, untrusted new script host — stand alone. **Text and DOM drift are capped below high confidence by design and can never alert on their own**, because a news homepage rewrites itself hourly. A verdict resting only on medium/low signals triggers a content double-tap: recapture after `CONTENT_RECHECK_DELAY_MS`, keep only signals present both times, re-score. A built-in trusted-host list plus `CONTENT_TRUSTED_HOSTS` stops every marketing pixel reading as a compromise. |
| Incident logging | Done | downtime / defacement / ssl_expiry / ssl_warning + severity. **One open incident per (domain, type)**, enforced by a partial unique index — a repeat detection bumps `occurrence_count` and `last_seen_at` instead of inserting, and does not re-alert. Previously a domain down for a day produced 288 rows and 288 emails. |
| Incident resolution | Done | Downtime and both SSL types auto-resolve when the condition clears (`resolution='recovered'`), which is what finally makes `GET /api/domains/:id/uptime` honest — it read every null `resolved_at` as "still down through now" and reported 0% for every day following any outage. Defacement never auto-resolves: after a real defacement the hash keeps differing from the baseline, so a passing check only happens once somebody already reset it. A person settles it as `accepted` (promotes the flagged state to the new baseline) or `false_positive` (baseline untouched). |
| Screenshot evidence | Done | Screenshots persist for the first time. Every call site had uploaded to a bucket named `screenshots` that no migration created and the runbook did not provision, `getPublicUrl` was called on private buckets so the stored URL would have 400'd anyway, and the failures were swallowed by a bare `catch {}`. Now: `src/storage/screenshots.js` owns bucket names and path layout, paths are stored and signed at read time (1 h TTL, batched per page), a failed upload logs at error level and records `details.evidence_error` for the UI, and `npm run setup:storage` provisions the buckets idempotently. |
| WhatsApp alerts | Done | Meta Cloud API, screenshot + caption (Dubai TZ). |
| Per-incident email | Done | Nodemailer SMTP, fires on downtime (high) and defacement (critical), **once per incident** rather than once per detection. Failures logged not thrown. `sendRecoveryEmail` is the counterpart, sent once when an incident auto-resolves. |
| Weekly PDF report | Done | PDFKit + Nodemailer, white-labeled per workspace, Monday 09:00 Dubai. |
| SSRF protection | Done | IPv4/IPv6 blacklist + DNS resolution validation on domain create, on-demand check, baseline reset. |
| Alert localization | Done | Incident emails and WhatsApp captions render in `workspace.locale` with RTL direction and bidi isolation on URLs/timestamps. The weekly PDF stays English by decision — PDFKit silently drops Arabic and correct output needs an embedded TTF plus shaping plus bidi; reasoning is recorded in `src/alerts/pdfReport.js`. |
| Worker liveness | Done | Heartbeat published to Redis every 30s under a 3-interval TTL. `GET /health` reports it; `GET /health/worker` returns 503 once stale — point an uptime monitor there. The worker container healthcheck reads the heartbeat rather than `pgrep`, which could not detect a process wedged on a hung page. |

### Billing (Tap Payments)

Plans in `src/config/plans.js`: Starter (free / 10 domains), Professional ($49 / 50), Enterprise ($149 / 200). Public `GET /api/billing/plans`.

Checkout with 3DS + saved cards, webhook verification against the Tap API (raw-body signature), billing state endpoint, immediate upgrade, downgrade scheduled to period end via `pending_plan_tier`, cancel/reactivate, paginated invoice history. Crons: hourly trial-expiry flip to `past_due`, daily 03:00 Dubai auto-renewal.

### Frontend

| Area | Status | Notes |
|---|---|---|
| Design system | Done | Tailwind v4 + shadcn/Radix restyled to the "dossier" language: navy surfaces (`#041C32`/`#04293A`), gold primary (`#ECB365`), orange/amber/steel signal palette, 2px radii, surface-step depth instead of shadows. `index.css` is 236 lines of tokens. Dark-only — there is no light theme. |
| Type system | Done | Self-hosted via `@fontsource`: Inter (body), JetBrains Mono (data/labels/buttons), Cormorant Garamond (display ≥ text-2xl), IBM Plex Sans Arabic (Arabic register). Zero external font requests. |
| UI library | Done | 31 components in `components/ui/` — shadcn primitives plus composites: `kicker`, `section-heading`, `dossier-grid`, `reveal`, `auth-shell`, `page-header`, `stat-card`, `status-dot`, `empty-state`, `data-table`. `DO-NOT-REGENERATE.md` records every restyled file. |
| Layout | Done | `bg-card` sidebar with 1px rule, mono uppercase nav (11px floor) with gold active rule, kicker section labels, DropdownMenu workspace switcher, Sheet mobile drawer + blur topbar, trial-banner Alert, Sonner toast host, cosmetic `RouteProgress` bar mounted at the App root. |
| Landing page | Done | Public marketing page at `/`: editorial hero, capabilities dossier grid, how-it-works, static pricing teaser, footer, auth-aware nav. Deliberately English-only. |
| Auth pages | Done | Login, Signup, ForgotPassword, AuthCallback, AcceptInvite on the `AuthShell` editorial register (glow radials, kicker → serif display, magnetic CTA). |
| App pages | Done | Dashboard, Domains, DomainDetail, Groups, Incidents, Team, Billing, Invoices, Settings. |
| Admin pages | Done | AdminDashboard, AdminWorkspaces, AdminDomains, AdminIncidents. |
| Dashboard | Done | 4-cell DossierGrid stat strip (value + trend, no sparklines — no per-stat series exists), incident-activity AreaChart wired to `activityByDay` with a 7d/30d ToggleGroup, activity feed, domain status map, `Reveal` section motion. Chart is titled "Incident activity", not "Uptime" — the honest label for the data. |
| i18n (frontend) | Done | `LocaleContext` with `t()` + `plural()`, en/ar catalogs (~500 keys each), `dir`/`lang` switching, RTL logical properties, directional icon mirroring, machine-readable data pinned LTR. Policy tests guard against hardcoded strings, missing keys, and font/typography drift. |
| Accessibility | Done | Focus-visible gold rings, `aria-label` on icon-only controls, labelled form fields, `prefers-reduced-motion` gate, and a skip-to-content link as the first focusable element targeting `<main id="main-content">`. |

### Infrastructure

Multi-stage Docker builds for API (node:22-alpine + Chromium, non-root, `/health` healthcheck) and frontend (Vite → nginx:1.27-alpine, SPA fallback, gzip, asset caching). Compose runs 5 services: `redis`, `api`, `worker`, `frontend`, `caddy` (automatic Let's Encrypt TLS, `/api/*` and `/health` proxied to Express, everything else to Nginx). Pino structured logging with per-component child loggers. `LOCAL_DEPLOYMENT_GUIDE.md` covers both Docker and direct-execution paths. `THREAT_MODEL.md` documents the security posture.

### Testing

| Suite | Files | Result |
|---|---|---|
| Backend unit | 8 — auth middleware, rate limiter, SSRF, i18n t(), catalog parity, API-surface guard, alert localisation, worker heartbeat | **all pass** |
| Backend integration | 4 — auth, domains, health, i18n locale | **all pass** |
| Backend security | 3 — IDOR, rate limit, SSRF | **all pass** |
| Frontend (Vitest + Testing Library) | 12 — LocaleContext ×3, catalogs, bidi, fonts, i18n policy, no-hardcoded-strings, typography, sanity, NotificationBell, Layout skip-link | **45/45 pass** |

Backend total: **167 tests, 167 pass, 15 suites** — green as of 2026-08-14.

Until then the suite reported 89 pass / 17 fail. All 17 were stale test-side
assumptions rather than product bugs, and 15 of them were a regression on the
redesign branch rather than a long-standing baseline (`main` passed them):

- **15 failures** in `unit/rateLimiter` + `security/ratelimit` — the branch added a
  `redis.status !== 'ready'` short-circuit so a down Redis falls through to the
  in-memory limiter immediately; both suites mocked the redis module without a
  `status` property, so every request took the fallback path and no assertion about
  the Redis path could hold. Fixed by mocking `status: 'ready'`, plus a new test
  covering the short-circuit itself, which had no coverage at all.
- **`unit/ssrf`** failed to load entirely (`dns.Resolver is not a constructor`) because
  the source resolves through a dedicated `Resolver` instance the mock didn't provide,
  contributing zero tests while appearing as one failure.
- **3 failures** in `integration/auth` — written against the pre-rename API: the mock
  omitted the `supabaseAuth` client the login route actually signs in through, so
  logins threw 500 instead of 401/200, and signup still sent `agency_name`.

Note for future audits: the old snapshot and the stored session memory both described
all 17 as "known baseline, not regressions". That was wrong for 15 of them. Establish a
baseline by running the suite against `main` in a scratch worktree rather than trusting
a recorded number.

Frontend caveat: the suite now covers the notification bell and the skip link in
addition to i18n, bidi, and design policy — but there is still no coverage of
page-level behaviour (forms, tables, dialogs, data fetching).

---

## What's Missing

### P0 — blockers

| Gap | Impact | Effort |
|---|---|---|
| **Leaked Supabase `service_role` key** | `.env.example` was committed with a real, signed `service_role` JWT for project `icvrqotterqoqanjcqkr`, valid to 2036-03-03. The file is now scrubbed to placeholders, but **git history keeps the key** — it must be rotated in Supabase, because history cannot be un-published. That key bypasses RLS entirely. | Trivial to rotate; see [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) Step 0 |
| Production deployment | Nothing provisioned: no host, domain, TLS, or production env vars. Runbook written; execution needs your accounts. | Medium — [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) |

### P1 — correctness / promise gaps

| Gap | Impact | Effort |
|---|---|---|


### P2 — growth & polish

Four items that were on this list are now built and described above: content-based
detection, maintenance windows, alert preferences, and the worker heartbeat. What remains:

| Gap | Value | Effort |
|---|---|---|
| ~~Light theme~~ — closed | See the presentation pass below. |
| ~~Broader page-level frontend tests~~ — closed | See the test pass below. |

| Multi-region checks | Fewer false positives. | Large |

---

## Schema

Canonical: **`supabase/migrations/`** — `00000000000001_base_schema.sql`, `…02_notification_read_tracking.sql`, `…03_grants.sql`, `…04_fix_rls_recursion.sql`, `…05_incident_lifecycle.sql`, `…06_content_baseline.sql`, `…07_alert_suppression.sql`, `…08_billing_integrity.sql`, `…09_invite_token_hash.sql`, `…10_query_indexes.sql`, `…11_incident_escalation.sql`, `…12_alert_channels.sql`, `…13_dns_baseline.sql`, `…14_whois_monitor.sql`, `…15_webhook_channel.sql`, `…16_status_pages.sql`, `…17_api_keys.sql`, `…18_oncall_schedules.sql`, `…19_heartbeats.sql`, `…20_status_page_subscribers.sql`, `…21_subscribe_double_opt_in.sql`, `…24_billing_cycle.sql`, `…25_status_page_domains.sql`, `…26_subscriber_whatsapp.sql`.

Tables (10): `workspaces`, `memberships`, `groups`, `domains`, `incident_logs`, `invoices`, `invitations`, `audit_logs`, `profiles`, `maintenance_windows`.

Migrations 13–14 add `domains.dns_baseline`/`domains.whois_baseline` (JSONB) and widen the incident type CHECK with `dns_change`, `domain_expiry`, `whois_change`. `incident_logs` carries lifecycle state: `status` (open/acknowledged/resolved), `resolution` (recovered/accepted/false_positive), `acknowledged_at`, `acknowledged_by`, `last_seen_at`, `occurrence_count`. `CHECK` constraints keep `status` and `resolved_at` from drifting, and `idx_incidents_one_open` is a partial unique index on `(domain_id, type) WHERE status <> 'resolved'` — an index rather than an application guard because `MAX_CONCURRENT_CHECKS` defaults to 5 and an on-demand check can race a scheduled one. Screenshot columns store paths (`screenshot_path`, `baseline_screenshot_path`), not URLs.

Storage buckets `baselines` and `incidents` (both private, 5 MB, png/jpeg) are provisioned by `npm run setup:storage`, **not** by a migration: `storage.buckets` has no stable column set to write against — `public` / `file_size_limit` / `allowed_mime_types` are added by the storage service's own migrations and are absent in a stack running an older storage version or none at all, which is exactly where a bad INSERT would land.

Because the Jest suite mocks Supabase and has no real-database harness, the lifecycle constraints are asserted by `scripts/verifyIncidentLifecycle.sql` — 10 invariants inside a rolled-back transaction.

RLS enabled on every table; policies use the `(select auth.uid())` subselect pattern for per-query evaluation. Triggers: `on_auth_user_created`, `trg_domain_audit`, plus `updated_at` triggers per table.

`docs/history/db/schema.sql` and `docs/history/db/migrations/002–006` are **historical only** and describe the pre-rename schema. Do not apply them. They moved from the repository root (`db/`) because a directory named `db/` holding a `schema.sql` reads like the place to start.

---

## API Surface

| Prefix | Endpoints | Auth | Notes |
|---|---|---|---|
| `/health` | 2 | none | API liveness (+ worker state, informational) and `/health/worker` which 503s on a stale heartbeat |
| `/api/auth` | 9 | mixed | signup, login, logout, forgot-password, refresh, me, workspaces, update-workspace, update-profile |
| `/api/billing` | 7 | mixed | plans (public), current, checkout, webhook (unauthenticated, signature-verified), cancel, reactivate, invoices |
| `/api/groups` | 5 | auth + workspace | Full CRUD |
| `/api/domains` | 7 | auth + workspace | CRUD + on-demand check + uptime history |
| `/api/baselines` | 2 | auth + workspace | View (member), reset (owner/admin) |
| `/api/incidents` | 4 | auth + workspace | List (+ `status` filter) + stats + acknowledge (any member) + resolve (owner/admin, defacement only) |
| `/api/maintenance` | 4 | auth + workspace | List (member) + create/update/delete (owner/admin). Alert suppression schedules. |
| `/api/notifications` | 2 | auth + workspace | List recent + mark read (NotificationBell consumes both; per-item read state since migration 34) |
| `/api/workspaces/:id/invites` | 3 | auth + owner/admin | Create, list, revoke |
| `/api/invites/accept` | 1 | auth | Token-based accept |
| `/api/admin` | 6 | auth + admin email | Stats, workspaces (list/get/patch), domains, incidents |

**Total: 52 endpoints across 11 route files.**

---

## Summary

The product loop is complete end to end: sign up → optionally group domains → add domains → the BullMQ worker checks on schedule → detects downtime, defacement, and SSL problems → logs incidents with screenshots → sends WhatsApp and email alerts plus a weekly PDF → full Tap Payments billing lifecycle. Multi-tenant isolation rests on membership-based RLS and is intact after the workspace/groups renames.

The dossier redesign is merged and pushed, CI passes on all three jobs, and both suites are green — 141/141 backend, 45/45 frontend. The two regressions the redesign left behind are closed: the notification bell is back (now on Radix DropdownMenu, mounted once per viewport) and the skip-to-content link is the first focusable element again. Onboarding was shortened too: a new user gets a first-run card under the page title instead of an empty dashboard with its only CTA three sections down, and that CTA deep-links straight into the add-domain form.

Two operational gaps closed since: the frontend's 45 tests now gate CI (they previously ran nowhere), and the worker publishes a liveness heartbeat — `GET /health/worker` returns 503 once it goes stale, which is the one alert worth wiring before customers arrive, since every other failure shows up in the UI but a dead worker does not.

What stands between here and paying customers is deployment, and it is now written down rather than improvised — [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) covers host provisioning, the Supabase checklist, every env var, and a numbered end-to-end verification of the payment → monitoring → alert path against real services. One thing in it is not optional: **rotate the `service_role` key that was committed in `.env.example`** (the file is scrubbed now, but git history keeps the value). TLS now works as shipped — the site address comes from `APP_DOMAIN`, 443 is mapped, and a local run gets Caddy's internal certificate instead of a failed ACME challenge.

The one genuine remaining product gap is closed: the API surface and both real-time alert channels now render in the right language. Backend errors follow the caller's UI locale; incident emails and WhatsApp captions follow the workspace's notification language, which is the setting Settings actually exposes. The weekly PDF stays English, deliberately and for a documented reason.

### Incident integrity (2026-08-15, `feat/incident-integrity`)

Two silent-correctness defects in the incident record are fixed. Neither raised an error, and both had been shipping the wrong thing to the UI.

Incidents had no lifecycle: `resolved_at` was written nowhere in `src/`, and `logIncident` inserted unconditionally. So a domain down for a day produced 288 rows and 288 emails; a certificate 13 days from expiry produced 288 `ssl_warning` rows every day; and the domain page's uptime chart was **fabricated** — `src/routes/domains.js` read every null `resolved_at` as "still down through now", so one five-minute outage pinned uptime to 0% for that day and every day after. Now there is exactly one open incident per `(domain, type)`, enforced by a partial unique index rather than an application guard, repeats bump a counter instead of inserting, alerts fire once per incident, and recovery writes a real `resolved_at`. Defacement is the deliberate exception: it never auto-resolves, because a defaced page keeps failing the hash comparison until somebody resets the baseline, so a person settles it as `accepted` or `false_positive`.

No screenshot had ever been stored. Every call site uploaded to a bucket named `screenshots` that no migration created and the runbook did not provision; `getPublicUrl` was called on private buckets, so even the right bucket name would have yielded a URL that 400s; and the failures were swallowed by a bare `catch {}`. Detection was unaffected — the hash is computed in memory — but there was no evidence to show, which would have made "better incident evidence UI" impossible to build. Paths are now stored and signed on read, uploads report failure loudly and record `details.evidence_error` for the UI, and buckets are provisioned by `npm run setup:storage`. Verified against real local storage: upload → sign → fetch returns `200 image/png`, and the public URL the old code stored returns **400**.

`src/worker/monitor.js`, a dead 476-line duplicate of the check pipeline, is deleted.

This is sub-project 0 of the P1 set — a prerequisite, not one of the seven items. What remains on that list: HTML/DOM content detection; maintenance windows merged with alert preferences and escalation into one policy layer; Slack and Telegram behind that layer; screenshot retention; and the real incident/evidence UI. Worker health was already done in `3dc6dd9`.

The processor's alert gating is now covered too (`tests/unit/processor.gating.test.js`, 18 tests). That was the last known coverage gap: every module it depends on was tested at its own boundary, but nothing checked that the processor *used* them correctly — which is where a silent regression would actually live. It pins the notify-once gate, the recovery path, both detectors and their severity interaction, the content double-tap including the recapture-failed case, and the three paths that must raise nothing at all.

### DOM content detection (2026-08-15, `feat/incident-integrity`)

Detection was one signal — a perceptual hash of a screenshot at 40% variance — which structurally cannot see the two most common real compromises of a legitimate site: a single injected line of text, and injections that are invisible by design (a hidden iframe, an off-screen SEO link block, a miner script). The page looks perfect and the hash agrees.

There is now a second signal, taken from the same page load. `capturePage` returns screenshot, post-JS HTML, final URL and a structured DOM observation from one navigation; the dead `captureHtml`, which loaded every monitored page a second time for a signal nothing consumed, is deleted. `content.js` turns the observation into a versioned fingerprint in `domains.baseline_content` and emits 15 named signal codes; `contentPolicy.js` scores them. Both land on the existing `defacement` incident type, so every piece of the lifecycle work above applies unchanged.

The design decision that matters is precision. Text and DOM drift are capped below high confidence and can never raise an alert alone, no matter how large — a news homepage legitimately rewrites itself hourly, and a product that pages you for that gets ignored when it matters. Drift is corroboration; structural findings stand alone. Anything resting on medium and low signals gets a second capture and keeps only what persisted, which is the same reasoning as the uptime double-tap and is what removes carousels and ad rotations from the picture.

Two deliberate deviations from the brief worth recording. Extraction runs inside the browser via `page.evaluate` rather than parsing the returned HTML in Node: there is no HTML-parser dependency in the tree, and computed style plus element geometry — which the hidden-link signal needs — only exist on a live page. And the content baseline is read from the database inside the worker rather than carried in the BullMQ job payload, because a fingerprint holds the page's normalised text and multiplying that across every queued job would push the whole fleet's page content through Redis every cycle.

Maintenance windows are **not** part of this: a deploy that legitimately rewrites a page will produce signals. The policy layer keeps a routine redeploy (text change, structure drift, a swapped script file) below the alert threshold, and suppression proper belongs to sub-project 2.

### Incident evidence UI (2026-08-15, `feat/incident-integrity`)

Content detection created a defect the moment it shipped: both incident views rendered `Visual variance: X%` for every defacement, so a content-only detection displayed its sub-threshold variance — say 3.2% — as the reason for a critical incident, naming a detector that had not fired. `frontend/src/lib/incidentSummary.js` now reads `details.detected_by` as the authority and leads with the strongest signal when the visual hash was not involved. Incidents recorded before content detection have no such field and were all visual, so its absence still means visual.

Three components under `frontend/src/components/incidents/` make the rest legible. `SignalList` renders each fired observation strongest-first with its confidence and the one detail that matters — the untrusted host, the hidden-link count, the redirect target — which is the payoff of keeping the detector observational rather than letting it emit a verdict. `IncidentEvidence` puts the baseline beside the capture taken at detection, because one screenshot tells an operator nothing about what the page was supposed to look like; missing images say so explicitly rather than rendering blank, which is how the storage bug hid for so long. `IncidentTimeline` shows detected → last seen → acknowledged → resolved with the reason it closed, and carries the occurrence count that replaced the wall of duplicate rows dedup removed.

47 new i18n keys per locale, nested under `incidents.` rather than adding three top-level namespaces for one feature area. 17 new frontend tests.

### Alert suppression and routing (2026-08-15, `feat/incident-integrity`)

Every alert used to fire unconditionally from four direct transport calls scattered through the worker — no preference, no schedule, no way to stay quiet during a planned deploy. That was survivable while the only detector needed 40% screenshot variance, which effectively never fires by accident. Content detection changed the arithmetic: a routine redeploy scores 5 against a threshold of 6, close enough that a busy site will occasionally cross it with nothing wrong.

`src/alerts/dispatch.js` is now the single point an alert leaves the system. It loads preferences and windows, consults `notificationPolicy.js`, fans out to the enabled channels, and records the outcome. It never throws — a transport outage must not fail a check that already succeeded — and it always writes back either `notified_at` or a `suppressed_reason`, because a silence with no recorded reason is indistinguishable from a bug. Adding Slack and Telegram (sub-project 3) is now an addition to one `fanOut` rather than a fifth copy of it.

`notificationPolicy.js` is pure, so every rule is tested against fixed instants in named timezones rather than the wall clock. Maintenance windows (`maintenance_windows`, one-off / daily / weekly, workspace-wide or per-domain, timezone-aware via `Intl` with no new dependency) outrank everything including a critical alert, because during a deploy a critical alert is precisely what the window was created to prevent. Quiet hours are the weaker statement — "I am asleep" — and can be overridden for critical. Recoveries are never suppressed by severity or quiet hours: withholding "it is fixed" leaves an operator believing a site is still down.

**Suppression stops the notification, never the incident.** Skipping incident creation during a window would corrupt the uptime computation — an unrecorded outage silently becomes uptime — and would hide the very change the window was scheduled to make safely. The ROADMAP entry proposes skipping checks or suppressing incidents; that was deliberately not done.

`alert_prefs` JSONB on `workspaces` and `domains`, domain shallow-merged over workspace, validated at the boundary because the column would otherwise accept `whatsap: false` and silently do nothing until an incident revealed it. Defaults are permissive, so an untouched install behaves exactly as before.

A `/maintenance` page lists and manages windows (mutation owner/admin-gated in the UI as well as the API), and an alert-preferences card in Settings covers channels, minimum severity and quiet hours with the critical override. Two things are deliberately absent from that form: any way to disable recovery notifications, because the policy never suppresses them and a setting for that would be a setting for being misinformed; and per-domain overrides, which are a domain concern and belong on the domain page.

**Not yet built:** escalation — a scheduled sweep re-notifying unacknowledged incidents past a threshold. It needs the dispatcher, which now exists, and is tracked as sub-project 2b.

What is left is deployment plus housekeeping — nothing in the tree blocks a launch.

### Hardening pass (2026-10-27)

A security, performance and UI-quality sweep across both stacks. Both suites
green after it: **344/344 backend** (6 new tests), **69/69 frontend**, lint and
both builds clean.

**The headline fix is a P0 in the product's core feature.** `computeHash`
consumes raw RGBA pixels, but both call sites passed the PNG-encoded screenshot
unchanged — the native addon rejected the short buffer outright and the JS
fallback hashed PNG container bytes, so the visual defacement detector compared
noise and flagged nothing, ever. `src/worker/image.js` is now the single decode
point (png-js, already in the tree via pdfkit), callers hash the *decoded*
dimensions (the capture clip height follows the page, not the viewport), and
`tests/unit/image.test.js` encodes real PNGs and pins identical → distance 0,
inverted → past threshold, on the real hasher. The Dockerfile builds the addon
in the deps stage (musl-built at deploy time, `npm prune --omit=dev` after), and
`.dockerignore` excludes the local glibc binary so it can't shadow the image's.

**Security.** The Tap webhook fails closed in production when
`TAP_WEBHOOK_SECRET` is unset, `timingSafeEqual` no longer 500s on
length-mismatched signatures, and a unique index on `invoices.tap_charge_id`
(migration 08) makes webhook idempotency real — the check-then-insert race can
no longer double-insert. `PATCH /api/auth/workspace` is scoped by the
workspace header (owner/admin) instead of "first membership wins". The plan
check on domain updates reads the *domain's* workspace, `group_id` is validated
against the domain's workspace on create and update (previously any workspace's
group could be linked), malformed UUIDs on domain delete answer 404 instead of
500, and the baseline reset endpoint gained the same Redis cooldown the manual
check has — it runs a full Puppeteer capture inside the API process. Admin
PATCH validates plan_tier/status/max_domains/name against the schema's own
enums, admin list filters are whitelisted like /api/incidents, strict rate-limit
buckets are now per-route (a NAT'd office's five failed logins no longer lock
out password resets from the same IP), the in-memory fallback evicts stale
entries on the Redis-not-ready path too, and the public `GET /api/billing/plans`
moved to the standard bucket. Incident list scope by workspace header when
present. The forgot-password error no longer forwards Supabase's raw message.
Frontend: `?redirect=` values pass through `safeRedirect` (path-only), the
server-supplied checkout URL must parse as https before `window.location`
assignment, and nginx now sends nosniff/DENY/referrer headers plus no-cache on
index.html.

**Performance.** Every page is route-split now (Landing stays in the entry
chunk) — the main bundle went from 821 KB to 669 KB and Billing, Team,
Maintenance et al. load on demand. The 9-query admin stats chain and the
workspace stats chain run concurrently with head-counts instead of full-table
row fetches; `requireWorkspace` reads membership+workspace in one embedded
query; boot fetches (`/auth/me` + workspaces) run in parallel; Caddy compresses
the API path (`encode zstd gzip`); the notification bell pauses its poll in
hidden tabs; AuthContext's value is memoised on stable callbacks.

**UI/UX.** Session restore renders a full-screen boot state instead of blank.
Add-domain and add-group dialogs disable double submits; delete flows use
styled, consequence-named confirmation dialogs in both locales instead of
`window.confirm` with hardcoded English. All date/time formatting goes through
one locale-aware `src/lib/format.js` (an Arabic user no longer sees `en-US`
dates interleaved with Arabic ones), `relativeTime` is deduped, the DataTable
error state takes a retry, the pagination footer is a shared component, and the
admin lists paginate server-side with i18n'd controls (the workspace list used
to pull every row to count in JS). index.html has a real title, description,
`color-scheme: dark` and theme-color. ~20 previously hardcoded UI strings have
catalog keys in both locales (en/ar parity: 604 keys each).

**Deliberately not done:** invite tokens are still stored in plaintext
(hashing them needs a data migration of live rows — tracked, P2), Recharts is
still a lazy 360 KB chunk (a hand-rolled SVG chart is the documented alternative),
and the weekly PDF stays English-only by decision.

### Backend hardening pass (2026-10-27, second round)

A backend-only follow-up covering what the first pass deliberately skipped.
344/344 backend tests green, lint clean. Migrations 09–10 are standard
PostgreSQL (PG11+ built-ins) and need `supabase db reset` or a `migration up`
on the next environment that runs them.

**SSRF pinning closed everywhere.** `capturePage` pinned DNS from day one, but
`httpCheck` and `sslCheck` connected to the hostname directly — a window
between SSRF validation and connect in which a rebind to an internal address
would sail through. Both now take the validated IP: `httpCheck` via a `lookup`
override (Host header and TLS SNI stay pointed at the hostname, certificate
verification unaffected) and `sslCheck` by connecting to the IP with
`servername` intact. `httpCheck` also gained a total deadline
(`HTTP_CHECK_TIMEOUT_MS`, default 20s) — previously only the socket-idle timer
existed, so a server dribbling bytes could hold a check open indefinitely.

**Invite tokens are hashed at rest.** Migration 09 replaces
`invitations.token` with a unique `token_hash` (backfilled in SQL), the create
route stores only sha256(token), and accept hashes the presented value and
looks it up by index — no token comparison, nothing for a table read or a
leaked dump to use. `scripts/seed.js` follows. Invite emails are format-checked
at the boundary, and signup now bounds `workspace_name` (100 chars) and
normalises the email exactly like forgot-password does, so a Mixed-Case signup
and a lowercase reset always describe one account.

**Worker reliability.** Chromium is recycled after 200 captures
(`BROWSER_RECYCLE_AFTER_CHECKS`) at the first zero-active-pages moment — a
long-lived worker no longer accumulates renderer memory for weeks. Domain URLs
are bounded to 2048 chars on create and update, before parsing or any DNS work.

**Operations.** One structured access-log line per request with an
`X-Request-Id` (honoured from upstream, echoed in the response header) so a
user report maps to exact log lines; `/health` probes log at debug so the
uptime monitor is not the loudest thing in the log. Migration 10 adds the
composite indexes the hot list patterns want: `(workspace_id, created_at DESC)`
on incident_logs, domains and invoices — every list endpoint filters workspace
and orders newest-first, and the separate single-column indexes forced a sort
of each workspace's rows.

### Alerting completion pass (2026-10-27, third backend round)

Two of the four remaining P2 gaps are now built, plus a billing-leak guard.
**353/353 backend tests** (9 new), lint clean. Migration 11 needs applying on
the next environment that runs migrations.

**Escalation sweep** (`src/worker/escalation.js`, cron every 5 min). The last
gap in the alerting story is closed: an open, unacknowledged incident that has
sitting past `ESCALATION_AFTER_MINUTES` (default 30) re-fires through the same
dispatcher — so maintenance windows, quiet hours and channel preferences apply
exactly as they do to a first alert. Levels advance only on a successful send,
each level one send, capped at `ESCALATION_MAX_LEVELS` (default 3); a
suppressed re-fire retries later rather than burning a level, because the
dispatcher has already recorded why nothing went out. Acknowledged incidents
never escalate — acknowledging is the "someone is on it" signal. Re-fires are
email-only by design: the WhatsApp defacement message is a screenshot-first
alert, and re-sending it without fresh evidence would either fail or mislead
(the dispatcher's `notifyIncident` takes an optional channel constraint for
this). The email carries a red "Escalation {level}" banner in the workspace
language. Migration 11 adds `escalation_level` / `last_escalated_at` plus a
partial index on open incidents.

**Screenshot retention** (`src/worker/retention.js`, daily 04:00 Dubai). Screenshot
storage has grown unbounded since PR #2 made evidence persist at all. Resolved
incidents' screenshots are deleted from the `incidents` bucket after
`SCREENSHOT_RETENTION_DAYS` (default 90; `0` keeps everything) and the stored
path is nulled, so the evidence UI says "no longer retained" instead of signing
URLs to objects that are gone. Baselines are never swept — they live in their
own bucket and are the detector's reference state — and open incidents keep
their evidence. Storage failure stops the sweep without clearing paths; a path
whose object is already gone is cleared rather than pinning its row forever.

**Downgrade sanity.** The domain limit is enforced only at creation, so the
checkout route let a 40-domain workspace schedule a downgrade to a 10-domain
plan and keep monitoring everything, indefinitely, on the cheaper tier. The
route now answers 409 with the exact counts when the target plan's cap is below
the current domain count, and the renewal cron logs loudly if a downgrade ever
lands over-limit some other way (admin patch, seed). One new i18n key pair.

Both new sweeps are worker-owned crons wired next to the scheduler, with unit
tests pinning the level semantics, the email-only constraint, the type list
(no `ssl_warning` — paging repeatedly about a certificate 13 days out is
noise), and the never-touch-a-baseline rule.

### Channel completion pass (2026-10-27, fourth backend round)

The small tracked backend promises are closed. **357/357 backend tests**
(4 new), lint clean.

**WhatsApp now serves every incident type.** The policy layer always approved
`whatsapp` for downtime and SSL incidents and the Settings toggle exposed it,
but the dispatcher only ever sent WhatsApp for defacement — the preference was
approved and then silently dropped, exactly the failure mode the preference
validation exists to prevent. Non-defacement incidents now send a plain-text
WhatsApp alert (`sendTextIncidentAlert`) carrying the same fields the email
renders — domain, type, severity, the one detail that matters, workspace, time
— composed in the workspace's notification language, with the image alert's
conventions carried over (Gregorian Dubai time, Latin digits, LTR isolates
around URLs and timestamps so an RTL caption cannot reorder them). Defacement
keeps the screenshot-first image message, falling back to text only if no
capture is attached. Recoveries stay email-only: a recovery is a receipt, not
an alarm. Localization tests pin both languages and the isolate behaviour.

**CSV export.** `GET /api/incidents/export` streams the workspace's incidents
as UTF-8 CSV (BOM included, so Excel opens Arabic domain URLs correctly) with
the same filter whitelists as the list endpoint, chronological order, and a
hard row cap (`INCIDENT_EXPORT_MAX_ROWS`, default 10000) — a truncated export
says so in its last line rather than silently lying by omission. Headers and
timestamps stay English/ISO-8601 by the same documented decision as the weekly
PDF: importers and spreadsheets consume this, not people reading prose.

**Honest unread count.** The notification bell's count was computed within the
20-row list window, so a workspace with 30 unread incidents showed a badge
capped at 20 forever. The count is now a real head-count over everything past
the read watermark, run concurrently with the list query.

**Queue depth in /health.** `GET /health` reports the BullMQ queue's
waiting/active/delayed counts — the fastest way to see checks being enqueued
faster than the worker drains them without opening BullMQ's dashboard. It never
gates the health code: a full queue is an observability signal, and failing the
API healthcheck over it would restart the wrong container.

### Feature completion pass (2026-10-27, planned two-pass batch)

The four remaining small/medium features are built, in two passes. **376/376
backend tests** (7 new), **78/78 frontend tests** (9 new), both lints and
builds green. Migration 12 needs applying with this code.

### Pass 1 — alerting completion

**Per-domain alert overrides.** The domain page's Settings tab ends its
"configure via API" era: `DomainAlertPreferences.jsx` mirrors the workspace
card with an inherit/override toggle — inherit saves `alert_prefs: null`, and
override saves exactly the fields the card owns, because the backend's shallow
merge means anything absent stays inherited. One vitest suite pins the payload
contract in both directions.

**Slack + Telegram channels.** Migration 12 adds `slack_webhook_url` and
`telegram_chat_id` to workspaces (the whatsapp_number pattern: destinations
per-workspace, credentials env-global — `TELEGRAM_BOT_TOKEN` for the product
bot; Slack's webhook URL is its own credential). The policy layer's `CHANNELS`
list gains both, which flows through validation and Settings for free. The
text-alert composer moved to `src/alerts/textAlert.js` (`alerts.text.*` keys)
so WhatsApp, Slack and Telegram render one vocabulary — bold markers for
WhatsApp, plain text for the other two, whose markdown dialects differ.
Recoveries follow the email's receipt-not-alarm rule on all text channels.
Settings gained an Alert destinations card; the dispatcher records
`no_channel_configured` honestly per channel. A new dispatch suite pins the
wiring: disabled channels are not called, a failing transport costs its channel
and not the dispatch, the escalation sweep's email-only constraint holds even
with every destination configured.

### Pass 2 — presentation completion

**Light theme.** The token architecture was built for this: one
`:root[data-theme="light"]` block — a warm paper register with the gold
primary darkened ~20 points for WCAG contrast on white, and every signal and
chart colour deepened one step. `ThemeContext` (LocaleContext-shaped:
`sentinel:theme` storage key, memoised, throwing hook) drives
`data-theme`, `color-scheme` and `theme-color`; a pre-paint boot script
(`public/theme-boot.js`, a same-origin file — no inline scripts, so the CSP
stays hash-free and exception-free; guard tests pin both sides) avoids a dark
flash for light users. Sonner tracks the theme (tolerant read — a ui primitive
renders without the provider). Settings gained an Appearance card;
the choice is device-local by design, not profile state.

**Arabic PDF.** The tracked "deliberately English-only" gap is closed by
changing renderers, not by bolting shaping/bidi onto PDFKit: the report is now
a self-contained HTML template printed by `page.pdf()` through the Chromium the
images already run. Chromium shapes and reorders Arabic natively, so
`workspace.locale` drives `dir` and labels (same contract as email and
WhatsApp), fonts (Inter + IBM Plex Sans Arabic, OFL, committed under `fonts/`
with a LICENSE note) are inlined as data: URIs — no external request, so
report generation cannot leak what it renders. pdfkit left the tree. The
deployment runbook's known-gaps row is retired. Seven tests pin RTL/LTR
rendering, self-containment, HTML escaping, and page cleanup on print failure.

What remains on the tracked list is large-by-design and gated on decisions
outside the code: multi-region checks (needs a second host), DNS/WHOIS
hijack detection (phased design recorded), and the two user-action P0s —
production deployment and the service_role key rotation.

### DNS hijack detection — phase A (2026-10-27)

The first of the two large tracked features is in, phased as recorded: this is
the 80% of hijack detection with no WHOIS dependency. **385/385 backend tests**
(9 new), **78/78 frontend tests**, lint and builds green. Migration 13 applies
with this code.

**The signal.** The classic domain hijack moves the authoritative nameservers
first — the attacker answers DNS, and the A record can go anywhere afterwards,
including to a pixel-perfect credential-harvesting copy of the site. The visual
and content detectors keep checking whatever the new DNS serves, so this
monitor is the one that says the answer is coming from somewhere new.

**The mechanics** (`src/worker/dns.js`, hourly cron `DNS_CHECK_CRON`,
`DNS_MONITOR_ENABLED=false` to turn off). Each sweep resolves every active
domain's NS set and compares against `domains.dns_baseline`: first observation
stores the baseline silently (never flag what there is no reference for); a
changed set opens one **critical `dns_change` incident** carrying both NS sets
as evidence, notified through the usual dispatcher (so maintenance windows,
quiet hours and the four channels apply); an unchanged set auto-recovers any
open dns_change — a nameserver reverting is observable, like an outage clearing,
so `dns_change` joined the auto-resolving types with recovery notifications. A
resolver blip is skipped, not treated as evidence. A-record monitoring is
deliberately out of phase A: CDNs and hosts move A records routinely, and
paging on that would teach users to ignore the channel.

**Resolution is one-sided.** `POST /api/incidents/:id/resolve` accepts
`dns_change` with `accepted` only — the nameservers verifiably changed, so
`false_positive` is not a thing to record. Accepting re-observes the live NS
set and writes it as the new baseline, then force-resolves, mirroring how
defacement acceptance re-baselines both detectors. The domain page offers
"Accept DNS change" to owners/admins with a confirmation that names the
consequence; the bell, incident summaries and type labels know the new type in
both languages. Nine new tests cover the sweep decisions, the sorted-set
comparison, the repeat-no-realert path, and both resolve branches.

### WHOIS monitoring — phase B (2026-10-27)

The DNS/WHOIS feature is complete. **398/398 backend tests** (13 new),
**78/78 frontend tests**, lint and builds green. Migration 14 applies with
this code.

**No WHOIS library.** WHOIS is a plain port-43 text protocol, so
`src/worker/whois.js` implements the client directly: query whois.iana.org for
the TLD's registry server (cached per process), query the registry, and follow
the `Registrar WHOIS Server:` referral once — registry answers redact the
expiry the registrar's copy carries. Registry rate limits are respected by
design: the sweep runs daily (`WHOIS_CHECK_CRON`, default 02:00 Dubai),
sequentially, paced by `WHOIS_QUERY_DELAY_MS` (default 250 ms).

**Two signals, two lifecycles:**

* `domain_expiry` — an expired domain can be re-registered by anyone, which
  makes lapse the second takeover vector. Mirrors the SSL pair exactly: a
  medium warning inside `DOMAIN_EXPIRY_WARNING_DAYS` (default 30), critical
  once lapsed, and auto-resolved when a renewal pushes the date back past the
  window, recovery notified.
* `whois_change` — a registrar move or a dropped transfer-lock flag, critical,
  with the previous and current registration as evidence. The baseline advances
  every sweep, so the same change is never re-detected while it sits open, and
  resolution is accept-only through the same owner/admin endpoint as dns_change
  (generalized into one `MANUAL_BASELINES` table): accepting re-observes WHOIS
  and writes the current registrar/status as the reference. An unavailable
  record during accept answers 500 rather than silently re-baselining from
  nothing.

Unparseable or refused answers are skips, never evidence — rate-limit refusals
look like missing fields, and the first observation of any domain stores its
baseline silently. Thirteen new tests cover the RDFF/ccTLD parsers, the
referral chain, and every sweep decision including the advance-past-the-flag
guarantee. With phase A (nameservers), phase B closes the DNS/WHOIS tracked
item; multi-region checks remain the only large item, gated on a second host.

### Page-level frontend test pass (2026-10-28)

The last un-gated tracked item is closed. **22 suites / 100 frontend tests**
(up from 16/78), backend untouched at 398/398, lint and build green.

New behavioural suites for the six pages where silent regressions would cost
the most:

* **Domains** — the add-domain payload (the NO_GROUP sentinel must reach the
  API as `group_id: null`), delete as a named-consequence confirmation that
  does nothing on the first click, and the error state's retry loop.
* **Incidents** — the list query contract (`page`/`limit`), a translated label
  for *every* detector type including the newest three (raw snake_case must
  never leak), occurrence folding ("Seen 3×"), and a resolved incident's
  resolution reason.
* **Billing** — the one place the SPA leaves for another origin: an https
  checkout URL navigates, a non-https one is refused with a toast and no
  navigation, and a downgrade schedules instead of navigating. jsdom's
  location is stubbed with an assignable href so the assignment itself is
  observed.
* **Team** — the invite dialog's payload (trimmed email, member default
  role), the returned link rendering, and API failures surfacing inside the
  dialog rather than vanishing.
* **AdminWorkspaces** — server-side pagination (page 2 actually requested)
  and the emptied max_domains field clamping to 1 instead of sending NaN.
* **lib/utils** — safeRedirect and isCheckoutUrl pinned as pure functions:
  protocol-relative and scheme-smuggled redirects fall back, checkout URLs
  must be https.

Writing them paid for itself immediately: the Domains page had **lost its
mount fetch** — an earlier refactor swapped the data-loading effect for the
unmount-cleanup effect, so the list would never have loaded in the app. No
test covered it; now four do. Also fixed along the way: the incidents filter
dropdown and type map were missing the three new detector types (and a
hardcoded "Type" label), the DataTable error state rendered its message twice
(title and description), the pagination footer's chevrons had ambiguous
"Page N" aria-labels (regressed when the shared component was extracted —
distinct previous/next labels restored via props), and two hardcoded English
strings in the downgrade modal.

### Self-audit fix pass (2026-10-28)

A fresh adversarial audit over everything the recent passes introduced (plus
the pre-existing check pipeline it touched) found 7 high, 5 medium and several
low findings. All verified and fixed; **406/406 backend tests** (2 new suites),
**100/100 frontend tests**, lint and builds green.

**The one that mattered most:** the pinned-IP navigation rewrite in the
screenshot capture was **empirically broken for HTTPS** — tested with a real
Chromium, the rewritten navigation times out because Chromium verifies the
certificate against the bare IP. A failed capture marks the domain
"healthy/inconclusive", which means visual and content detection had silently
never run for any HTTPS domain. The rewrite is replaced with a
navigation-level private-IP block (resolve-and-abort), which preserves the
SSRF guarantee without touching TLS; Node-side checks keep their lookup-based
pinning, where SNI survives. The residual window — a rebind to an attacker's
public IP — is a site replacement the detectors see, not an SSRF.

Also fixed, verified against Tap's published webhook documentation: the
signature gate now implements the documented `hashstring` scheme (HMAC-SHA256
over ordered payload fields keyed with the Secret API Key) — the raw-body HMAC
it used before would have rejected every genuine webhook the moment a secret
was set. Both schemes are accepted in transition; the API charge
re-verification remains the authoritative backstop. A new integration suite
pins the gate.

The rest, in brief: accepting a `whois_change` queried WHOIS with the full URL
(dead endpoint — now the hostname); the WHOIS baseline no longer advances past
a flagged change (fold-ins preserve the reference → now evidence, mirroring
the DNS monitor); an SSL check *error* no longer reads as "certificate
expired" (an unreachable site no longer opens a critical ssl_expiry and
"recovers" open warnings — `valid: null` means no observation); channel
reachability requires env credentials, so a missing Telegram/WhatsApp token
records `no_channel_configured` instead of stamping `notified_at` on an alert
that never left; changing a domain's URL clears every detector reference
(screenshot hash, content fingerprint, DNS, WHOIS — otherwise the operator's
own change opened a guaranteed critical defacement); repeat detections no
longer upload orphaned screenshots every five minutes; `recordOutcome` never
erases the receipt of an earlier alert; the escalation sweep claims levels
conditionally before sending (overlapping crons cannot double-page) and
consumes the level on `no_channel_configured` instead of retrying forever; a
severity raise on fold-in (expiry warning lapsing to critical) now notifies;
the baseline hash is read at check time rather than carried in the job payload
(an accepted defacement is no longer re-flagged by its own queued job); and
the low set — browser-recycle race, post-header body-dribble cap, workspace
throttle no longer burning the per-domain cooldown, stats endpoints no longer
rendering failed head-counts as zero, admin PATCH UUID guard.

### Hardening + performance pass (2026-10-28)

**The SPA finally has a Content-Security-Policy.** nginx now sends a strict
policy for the built app — `script-src 'self'` (no inline scripts anywhere,
guaranteed by the csp.test guards), `style-src 'unsafe-inline'` (React writes
style attributes), `img-src https:` for signed screenshot URLs on the
deployment's storage host, `connect-src` scoped to same-origin plus the
Supabase project. Verified empirically, not by reading: the built bundle was
served with the exact header and loaded in headless Chromium across the public
routes — zero `securitypolicyviolation` events, all pages painted.

**Performance.** The dependency mass is split out of the app chunk
(react-vendor / supabase / vendor), so vendor code stays cached across
app-code deploys — the app chunk is now 121 KB of actual application plus
catalogs. The @fontsource imports moved to subset files (latin / arabic): the
app ships two locales, and the cyrillic/greek/vietnamese @font-face blocks
were ~75 KB of dead CSS — index.css dropped from 137 KB to 61 KB. The fonts
guard test pins the subset imports.

CI was checked and already gates everything new (backend jest, frontend
vitest + build, both Docker images). A flaky ThemeContext test (a jsdom
localStorage stub leaking across suites in a shared worker) was fixed and
verified with three consecutive full-suite runs.

### Coverage completion pass (2026-10-28)

Behavioural suites now exist for **every interactive page**. **26 suites /
112 frontend tests** (4 new), backend 406/406, lint and builds green.

New: **Invoices** (the page/limit contract, page-2 navigation through the
shared footer, empty state), **Groups** (create payload with all four fields,
delete as a named-consequence confirm that preserves domains), **AcceptInvite**
(no-token explanation, signed-out routing that preserves the token through the
redirect, auto-accept, failure + retry), and **Settings** (destination fields
clearing to explicit nulls — an empty string would look configured while doing
nothing). Two hardcoded English paragraphs on AcceptInvite slipped past the
length-limited hardcoded-string heuristic; both now have keys in both locales.
The Settings suite also surfaced a test-authoring footgun worth recording: a
mocked context returning fresh object literals per render is an infinite
render loop for any page with a `[workspace]` effect — mocks must hold stable
references.

### Verification-as-gate pass (2026-10-28)

The one-off empirical checks are now permanent CI gates. The browser
verification script (`frontend/scripts/verify-csp.mjs`, `npm run verify:csp`)
serves the built `dist/` with nginx's exact CSP header, loads the public
routes in headless Chromium, and fails the run on **any**
`securitypolicyviolation`, page error, or console error — the same guarantee
the audit gave the app once, now on every push. The CI frontend job grew the
step (runners ship Google Chrome; `CHROME_PATH` targets it).

The script also guards bundle sizes: the app chunk must stay under 200 KB and
total JS under 1.7 MB — a new heavy dependency can no longer land silently.
(The first run caught itself: a blunt total-assets limit tripped over the
legitimate woff+woff2 font pairs, so the guard is scoped to JS.)

README's test counts refreshed (406 backend / 112 frontend, plus the
verification pass). A single flaky frontend failure appeared in one loaded
run and could not be reproduced in three consecutive clean runs nor isolated
per-suite — noted, watched.

### Hygiene pass (2026-10-28)

An env-var audit diffed every `process.env` read against `.env.example`:
eight used-but-undocumented variables are now documented (ALERT_TIMEZONE,
FRONTEND_DEV_URL, the SMTP timeout trio, DNS/WHOIS monitor switches,
WORKER_HEARTBEAT_READY_TIMEOUT_MS), and every documented knob was verified to
actually be read — the four CONTENT_* thresholds and CONTENT_TRUSTED_HOSTS
are all wired in content.js/contentPolicy.js. AGENTS.md, CLAUDE.md and
LOCAL_DEPLOYMENT_GUIDE.md were swept for staleness: no harmful drift found.

Stability: the single flaky frontend failure from the previous pass could not
be reproduced in six sequence-shuffled runs, and the backend passed twice
back-to-back — the earlier loaded-run failures coincided with parallel
headless-Chromium verification runs competing for resources, not test-order
dependence.

### Roadmap Phase 1 kickoff (2026-10-28)

The competitor-comparison plan is approved and Phase 1 has begun — the two
quick agency wins are built. **409/409 backend tests** (3 new suites),
frontend 112/112, lint and builds green. Migration 15 applies with this code.

**Generic webhook channel (1.3).** The fifth alert channel, and the one that
unlocks Zapier/Make/n8n and every integration the product will never build
natively. Workspaces set an HTTPS URL; every incident and recovery is POSTed
as a stable JSON envelope (`event`, `workspace`, `domain`, `incident
{id,type,severity,status,details}`, `occurred_at`, plus the human `text`) — a
documented contract: fields appear, never disappear, additions are new keys
only. Slotted into the dispatcher like every channel: derived from
`CHANNELS`, reachability = destination + https validation at settings time,
failures collected per channel. Frontend: toggle in Alert preferences, field
in Alert destinations, en/ar keys.

**White-label client reports (1.2).** `POST /api/groups/:id/report`
(owner/admin, strict rate limit): renders the verified Chromium PDF pipeline
for just that client's domains — "Prepared for {client}" in the header, gold
branded — with a localized cover email to the group's contact address
(workspace locale drives it, per the one-address-one-language rule). Gated on
the plan's `pdf_reports` flag; refuses groups without a contact address;
scoped by workspace like every group route. The PDF pipeline's `sendReport`
gained a localized-cover parameter; the weekly report path is unchanged.

Roadmap order continues: status pages (1.1, the L item) → public API + keys →
on-call schedules → heartbeats → Integrity Score → multi-region groundwork.

### Phase 1.1 — Public status pages (2026-10-28)

The largest roadmap item is built: **public, unauthenticated status pages at
`/status/:slug`** — the agency's client-facing surface and the biggest
competitive gap against Better Stack, closed. **424/424 backend tests**
(1 new suite + uptime extraction), **115/115 frontend tests** (public page
smoke), lint, build, and the CI browser/CSP gate all green. Migration 16
applies with this code.

**Backend.** Migration 16 adds `status_pages` (one per workspace, unique slug,
title, published flag, `domain_ids` selection where `{}` = every active
domain) with RLS. The public endpoint — `GET /api/public/status/:slug`, on the
same router family as the other unauthenticated routes — serves a **strict
field allowlist**: per-domain current status and 30-day uptime series, and
incident history reduced to type/severity/status/dates. Never incident
details, screenshots, or workspace internals — a test asserts the leak
properties on the serialized response. `Cache-Control: public, max-age=30`
on the response; unpublished slugs 404. The workspace CRUD (`GET/PUT
/api/status-page`, owner/admin to write) validates slug shape and domain-id
UUIDs and answers 409 on a globally taken slug. The 30-day uptime math moved
out of the domains route into `src/lib/uptime.js` — the domain page, the
status page, and any future consumer now answer from one implementation.

**Frontend.** `/status/:slug` renders outside the auth guard: overall-status
banner, per-domain rows with a dependency-free 30-day uptime bar (color-stepped
SVG-free), incident history, and a "Powered by Sentinel" footer. The Settings
editor (owner/admin) manages slug, title, publish toggle, and domain
selection, with a slug suggested from the workspace name on first run. The
frontend catalog namespace guard was widened once, deliberately, for the new
public surface.

### Phase 2.1 — Public API + workspace API keys (2026-10-28)

The versioned, machine-facing API is live. **432/432 backend tests** (1 new
8-test suite), **115/115 frontend**, lint and builds green. Migration 17
applies with this code.

**Credentials.** Migration 17 adds `api_keys` (workspace FK, name, sha256
key_hash UNIQUE, display prefix, last_used_at, created_by) with RLS: members
read, owner/admin write. The raw `sk_live_…` key is returned exactly once at
creation — the stored record carries only the hash and a display prefix, the
same pattern invitations have used since migration 09. The prefix makes a
leaked key identifiable in logs and secret scanners.

**The gate** (`src/middleware/apiKeyAuth.js`): `Authorization: Bearer
sk_live_…` → sha256 → one indexed lookup → `req.workspace` stamped exactly
like `requireWorkspace` does for session routes. Session tokens do not open
v1 (the key must start with `sk_live_`); an inactive subscription suspends
API access (403, not 401 — auth succeeded, the account is the problem);
`last_used_at` updates fire-and-forget. The surface guard tests forced the
auth messages through the catalog like every middleware.

**Endpoints (read-only v1).** `GET /api/v1/domains` (paginated), `GET
/api/v1/domains/:id` (with the 30-day uptime series from the shared lib),
`GET /api/v1/incidents` (type/status filters, whitelisted like every list),
and `GET /api/v1/openapi.json` — a machine-readable 3.0.3 contract so
consumers can generate clients. v1 is deliberately read-only: writes stay in
the product until a customer asks.

**Frontend.** An API-keys card in Settings (owner/admin): create with a name,
the one-time raw-key display with an explicit "copy now" boundary, a table of
prefix/last-used, and immediate revocation.

### Phase 2.2 — On-call schedules (2026-10-28)

Better Stack's on-call is the table-stakes feature this closes: a weekly
rotation among workspace members whose personal channels join every dispatch.
**438/438 backend tests** (2 new suites), **118/118 frontend** (rotation
resolver + editor), lint and builds green. Migration 18 applies with this
code.

**The mechanism.** Migration 18 adds `oncall_schedules` (one per workspace,
enabled flag, denormalized member list `[{user_id, email, whatsapp_number}]`,
rotation start) and `profiles.whatsapp_number` — the per-person number, unlike
the workspace's shared one. `src/lib/oncall.js` resolves the on-duty member:
pure, injectable, week-indexed off `starts_at` — week 0 first member, week 1
second, wrapping. With no schedule, no members, or disabled, it returns null
and dispatch falls back to exactly the pre-on-call behavior.

**The widening rule** (pinned by tests): enabling a schedule adds the
on-duty member's personal email and WhatsApp as their own copies alongside
the workspace channels — enabling widens, never narrows. Same-address dedupe
(one inbox, one send), WhatsApp recipients deduped, recovery copies included,
a failed personal send costs only its own attempt, and the policy layer still
governs everything (windows and quiet hours suppress the personal copies too).
The member list is denormalized at save time so the 3 AM resolver never joins.

**Settings editor.** Roster with roles, enable toggle, rotation start date,
and arrow-reordering (top of the list is week 0). en/ar keys throughout.

### Phases 2.3 + 2.4 — scheduler bounds + heartbeats (2026-10-28)

**2.3 — the scheduler is bounded.** `enqueueDueChecks` selected every active
domain per cycle; it now takes `SCHEDULER_BATCH` (default 500) oldest-checked-
first, so a fleet beyond the batch waits one five-minute cycle instead of the
query growing without limit. Ordering means the tail is exactly who is next
due. No behavior change at current scale — the guard is for the scale this
plan is building toward.

**2.4 — customer heartbeats (cron monitoring).** The customer's scheduled
jobs ping `POST /api/heartbeats/:token` after every successful run; a worker
sweep (every 2 minutes, `HEARTBEAT_CHECK_CRON`) opens a critical-sibling
`heartbeat_missed` incident (high severity) when `last_ping_at + period +
grace` has passed, and the next ping auto-resolves it with a recovery — the
exact lifecycle of the SSL pair. Never-pinged heartbeats are never flagged
(no reference moment); disabled ones are skipped. The ping endpoint is
deliberately dumb: one hash lookup (sha256 at rest, migration 09's pattern —
the token IS the credential), one timestamp write, 202 for any well-formed
token, 404 for unknown ones with identical shape. CRUD lives in Settings
(create with one-time ping-URL display, client-side derived healthy/late
status, pause/edit/remove). **448/448 backend tests** (1 new suite),
**121/121 frontend** (heartbeat card), lint and builds green.

### Phase 3.2 — the Integrity Score (2026-10-28)

The marketing artifact no competitor has: one 0–100 number per domain
aggregating its security posture from every detector the product runs.
**455/455 backend tests** (1 new 7-test suite), **121/121 frontend**, lint and
builds green.

**The function** (`src/lib/integrityScore.js`) is pure, injectable, and
versioned (`VERSION = 1` — a score computed by v1 and one by v2 are not
comparable). Components and weights: certificate headroom (25), registration
headroom (20), DNS/WHOIS stability (20), open incidents (15, costed by
severity), check freshness (10), defacement (10). Three rules do the work:
unobserved signals are neutral (half credit, never punishing — a domain is
not flagged for what we haven't seen), every input is clamped before
weighting, and **an active defacement caps the score at 40** — a compromised
site cannot score well because its certificate is fine.

**Wired (v1 of the rollout):** `GET /api/domains/:id` computes and returns
`domain.integrity` (score, version, per-component breakdown), and the domain
page renders it as a semicircle dial with the component breakdown beside it.
The weekly PDF and status-page badge are the next surfaces when wanted — the
function is shared, the wiring is mechanical.

Seven tests pin: determinism, the proportional SSL penalty, the DNS-half
zeroing on an open change, the neutral-half-credit for unobserved baselines,
the defacement cap, and the clamp in both directions.

### Phase 3.1 — multi-region groundwork (2026-10-28)

The roadmap's backend work is complete. **461/461 backend tests** (1 new
6-test suite), **121/121 frontend**, lint and builds green. No migration —
regions are deployment config.

**One job per (domain, region).** The scheduler reads `CHECK_REGIONS`
(default `primary`) and enqueues one check job per region per due domain,
with the region in the job payload and the jobId. One region: byte-for-byte
the pre-region behavior. Two: the fleet runs the same checks from both hosts.

**The confirmation policy** (`src/worker/regions.js`): a failure observed by
one region in multi-region mode is `suspected` — the incident still opens and
still carries the evidence (region + `confirmation_regions` in details), but
paging waits until `REGIONS_CONFIRM_MIN` distinct regions agree inside
`REGIONS_CONFIRM_WINDOW_MS` (default 2 regions, 10 minutes). Repeat
observations from the same region never corroborate — the rule is distinct
regions — and observations expire with the window. Single-region deployments
confirm immediately: identical to the pre-region behavior, pinned by tests.

The observation store is in-memory with a TTL: losing it on restart costs one
extra observation cycle, never an incident. The gate stands — validating the
two-region flow end-to-end needs the second host; the schema-free groundwork,
policy, and tests are done, so a second region later is "deploy there + add
to CHECK_REGIONS".

**The tracked roadmap is now complete**: status pages, client reports,
webhook channel, public API + keys, on-call schedules, scheduler bounds,
customer heartbeats, the Integrity Score, and multi-region groundwork.
Remaining: Phase 4 polish (SSE live updates, status-page subscriptions,
maintenance windows on status pages) and the user-action P0s — deployment and
the service_role key rotation.

### Phase 4 — polish that compounds (2026-10-28)

The roadmap's final phase, all four items. **468/468 backend tests** (1 new
SSE suite + status-page subscribe tests), **121/121 frontend**, lint, build,
and the browser/CSP gate green.

**4a — live incident updates (SSE).** The worker publishes incident events to
Redis pub/sub (`sentinel:events:ws_{id}`) from `logIncident` and the recovery
path; the API streams them at `GET /api/events/stream` (auth by Bearer,
narrowable to one domain, 25s keep-alive pings, subscriber connections share
one Redis subscription connection). The frontend consumes via fetch +
ReadableStream — EventSource cannot send Authorization headers — through
`useIncidentStream`, wired into DomainDetail: an incident event for the
viewed domain triggers a data refresh, with polling untouched as the
fallback. Frame format and filters are pinned by a pure-function suite.

**4b — status-page subscriptions.** Visitors opt in at `/status/:slug` with
an email (`POST /api/public/status/:slug/subscribe` — strictly rate-limited,
re-subscribing is a silent success so the endpoint cannot enumerate
subscribers). Dispatch adds published pages' subscribers (capped at 50) as
extra email recipients with their own copies. Migration 20 adds the table.

**4c — maintenance banner.** The public status payload now includes the
workspace's active maintenance windows, and the public page renders a
scheduled-maintenance banner — the visible half of the suppression feature
that already existed.

**4d — integration guidance** lives in the Settings surfaces themselves
(Alert destinations and API keys carry setup hints inline) — a separate
directory page was judged redundant.

### Integrity Score — all surfaces wired (2026-10-28)

The score now appears everywhere the plan listed. **471/471 backend tests**
(1 new wrapper suite), **121/121 frontend**, lint and builds green.

* **Domains list** (`GET /api/domains`): per-row score via one workspace-wide
  open-incidents query grouped client-side — no N+1. Baseline JSONB is
  stripped from the response; only `{score, version}` ships.
* **Dashboard** — the domain map shows each domain's score, color-tiered, and
  fixed a latent status-key mismatch (`d.status` vs `last_status`) that left
  every map dot on "unknown".
* **v1 API** — `GET /api/v1/domains` and `/domains/:id` include `integrity`.
* **Public status pages** — per-domain score on the public payload and
  rendered on the page (the visible trust signal for clients).
* **Weekly PDF** — per-domain score beside the status and an average in the
  summary strip.

A `scoreForDomain(row, incidents)` wrapper derives the score from the raw row
shapes each surface already holds, so no surface repeats the derivation. The
wrapper's own tests pin the stacking rule (an open dns_change costs the DNS
half AND the critical-incident component — intentional).

### Integrity Score — Dashboard surface + dial test (2026-10-28)

The last letter-of-the-plan surface. The Dashboard's stat strip gained an
**Avg integrity** cell (client-side average across scored domains, color-
tiered trend), the domain map shows each domain's score beside its URL, and
**the Dashboard now streams live incident events** through the same SSE hook
DomainDetail uses — the map and stats refresh the moment the worker reports,
with polling as fallback. While lifting `fetchData` to component scope for
the stream, the locale-switch refetch semantics were preserved explicitly
(`[t]` deps, lint-disabled with the reason inline).

The IntegrityDial got its own component test (tier labels and the
score/version contract). **471/471 backend, 123/123 frontend** (2 new),
lint, build, and the browser/CSP gate all green.

### Launch-readiness pass (2026-10-28) — the improvement plan

Three audits (production-readiness, product/UX, code health) drove the
launch-readiness plan. All four phases built. **476/476 backend tests**
(3 new suites), **123/123 frontend**, lint, build, and the browser/CSP gate
green. Migrations 21–22 ship with this code.

**Phase 1 — trust & safety.** Logout actually revokes the session
(admin.signOut with the caller's token; the dead /refresh route,
stampSession no-op, cookie-session middleware, and refresh_token response
fields are all gone). Email verification enforced at signup: no
auto-signin, the page shows a verify-email notice, and dispatch skips the
email channel for unverified owner addresses (lookup errors fail open —
transient blips must not mute alerts). Heartbeat ping rate-limited; v1 API
rate limit keyed per API key (keyBy option in rateLimiter.js) instead of
per IP; status-page subscribe is now double opt-in with one-click
unsubscribe (migration 21); login lockout (5 failures → 15 min, audit-
logged).

**Phase 2 — operate the product.** Sentry env-gated (@sentry/node in API +
worker, @sentry/react in the SPA, hidden source maps); `/metrics`
(Prometheus: HTTP duration/status, queue gauges, heartbeat age, alert
outcomes); self-alerting worker cron (queue backlog ≥3 cycles or stale
heartbeat → OPS_EMAIL with cooldown); `scripts/backup.sh` (pg_dump + bucket
tar + S3 mirror) and `scripts/restore-test.sh`; `deploy.yml` (tag → GHCR by
SHA → SSH scaffold with health gate, gated on DEPLOY_ENABLED); compose
hardening (mem limits, log rotation, worker stop_grace 90s); retention now
prunes resolved incidents and audit_logs past 365 days (migration 22 adds
the composite index the per-domain uptime queries want).

**Phase 3 — frontend resilience.** ErrorBoundary wrapping the router
(reload action, Sentry hook); recharts carved out of the vendor chunk
(~300KB lazy charts chunk); jest coverage off the hot path + `test:coverage`
script; CI maxWorkers pinned.

**Phase 4 — code health.** `src/lib/validate.js` (isUUID + paginate with
uniform clamps — fixes admin/billing unbounded-offset drift); oncall route
N+1 fixed and profiles scans filtered; checkJs on the three documented lib
modules via `npm run typecheck` (non-blocking CI advisory) — it caught real
null-narrowing and shape issues in integrityScore.js on the first run.
(Expanded to 11 lib/config files on 2026-11-06 — see the type-surface pass
below.)

### Phase 1 (round 2) — Annual billing (2026-11-04)

The billing cycle is now first-class. **Migration 24** adds
`workspaces.billing_cycle` ('monthly' | 'annual', default monthly). Checkout
accepts `billing_cycle`, charges the plan's `annual_price` (2 months free:
professional 490 / enterprise 1490), records the cycle at charge creation,
and encodes it in the charge reference (`ws::tier::cycle`). The webhook
parses the 3-part reference (legacy 2-part charges default to monthly),
extends the period 365 days for annual, and the renewal cron charges and
extends cycle-aware. The Billing page gains a Monthly/Annual toggle with
per-cycle price display. Legacy 2-part references (all existing invoices)
continue to parse as monthly.

### Phase 2 (round 2) — Custom-domain status pages (2026-11-04)

A workspace can now serve its public status page from its own hostname.
**Migration 25** adds `status_pages.custom_domain` (globally unique),
`custom_domain_verified_at` and `custom_domain_token`, plus a partial index
over published+verified domains for the lookup paths.

**Ownership proof.** `src/lib/domainVerify.js` — CNAME at the app host OR a
TXT record `_sentinel-verify.<domain>` carrying `sentinel-verify=<token>`,
both through the OS resolver with a 5s timeout. Absence returns
`{ verified: false }` — "not yet" is the normal state while records
propagate, not an error. The losing timeout side is cleared (no dangling
handles).

**Routes.** `GET /api/public/domain-check` is the Caddy on-demand-TLS ask
endpoint (200 iff published+verified custom domain) — without it, any
hostname pointed at the server could burn ACME rate limits for the whole IP.
`GET /api/public/status/by-host/:hostname` resolves a page by custom domain;
it and the by-slug route now share one `buildPublicStatusPayload` helper, so
curation, uptime series, maintenance windows and integrity stay shape-
identical across both surfaces (the by-host route previously drifted: no
uptime, no domain curation, no maintenance). `POST
/status-page/custom-domain/verify` is the owner/admin DNS-proof check. The
PUT only regenerates the token and resets verification when the domain VALUE
changes — the editor sends the field on every save, and rotating an
unchanged domain's token would silently de-verify it. The GET returns the
stored token (it ships in a public TXT record, so it is not a secret), which
keeps the DNS instructions visible across reloads while unverified.

**Frontend.** The Settings editor gains the custom-domain section (input,
TXT instructions, verify button, verified badge). The SPA detects a custom
hostname at build time via `VITE_APP_DOMAIN` (bare hostname, no scheme/port;
unset in dev = every host is the app host) and renders the status page
by-host at `/` instead of the landing. Subscribe still targets the slug
endpoint — the by-host payload carries `page.slug`.

**TLS.** The Caddyfile gains the `on_demand_tls { ask … }` block and a
catch-all `https://` site that proxies API+SPA for custom hostnames;
certificates are issued only after the ask endpoint approves the hostname.

**Ops wiring.** The frontend Dockerfile and compose/deploy pipelines pass
`VITE_APP_DOMAIN` (= `APP_DOMAIN`); DEPLOYMENT.md documents the operator
flow. Tests: `tests/unit/domainVerify.test.js` (6 — CNAME/TXT/absence/
mismatch/timeout) and status-pages integration coverage for by-host parity,
domain-check allow/deny, PUT token semantics (set/clear/unchanged/changed)
and the verify route (22 in the file, 496 backend total).

### Phase 3 (round 2) — WhatsApp status-page subscribe (2026-11-04)

Status-page subscribers can add a WhatsApp number as a second channel.
**Migration 26** adds `status_page_subscribers.whatsapp_number` (optional —
the email remains the double-opt-in identity, so no second Meta template is
needed for confirmation) plus a partial index matching the dispatch lookup.
The public subscribe route normalises the number (digits + optional leading
`+`, 8-15 of them; `InvalidWhatsappNumber` otherwise, backend i18n en/ar).

**Delivery.** `sendTemplateAlert(phoneNumber, parameters)` in whatsapp.js —
business-initiated sends outside the 24h customer-service window are
template-only, so subscriber copies ride ONE env-configured approved
template (`WHATSAPP_ALERT_TEMPLATE`, `WHATSAPP_ALERT_TEMPLATE_LANGUAGE`,
positional body parameters: page name, domain, type, severity). Unconfigured
env → skip with a warning, never fail the dispatch. Dispatch loads numbers
with the subscriber roster (confirmed, not unsubscribed, deduped, same
50-send ceiling), skips numbers that already received the workspace/on-call
copy, and treats subscriber numbers alone as making the whatsapp channel
reachable — a workspace without its own number still notifies its
subscribers. Recoveries stay email-only.

**Frontend.** The subscribe form gains an optional WhatsApp field
(digits-only sanitising, `status.subscribe.whatsappLabel` en/ar);
`subscribeToStatus(slug, email, whatsappNumber)` omits the field when empty.

Tests: whatsappTemplate unit (4 — request shape, language, env gate,
stringified params), dispatch.channels +3 (dedupe/no-repeat, subscriber-only
reachability, no recovery sends), status-pages integration +2 (number
normalisation + storage, malformed rejection) — backend 505, frontend 127.

### Phase 4 (round 2) — frontend resilience & code health (2026-11-04)

**Recharts is gone.** `src/components/charts/AreaTrend.jsx` renders the
uptime and incident-activity charts as one dependency-free inline-SVG area
chart (gradient fill, sparse date ticks, hover tooltip, RTL-safe LTR axis,
role=img aria labels). Both chart components are thin wrappers now; the dep
and the vite `charts` manualChunk branch are removed. Total initial JS:
1.22 MB → 0.88 MB (−28%), and the eager vendor chunk drops 263 KB → 202 KB.

**useApiQuery** (`frontend/src/lib/useApiQuery.js`) — the shared list/detail
fetch pattern (mount-fetch, unmount guard, refetch, setData; errors stored
raw and localized at render so a locale switch re-renders). Migrated:
Incidents, Invoices, Maintenance, Groups, Team, Billing, AdminIncidents,
AdminDomains, AdminWorkspaces. Deliberately left hand-rolled: Domains and
DomainDetail (fetch interwoven with the SSE stream hook) and
PublicStatusPage (custom loading/not-found states).

**Incidents CSV export** now calls the backend's existing
`GET /api/incidents/export` through a new blob `responseType` in fetchApi —
one source of truth for the columns (id/variance/status_code included),
replacing a client-side re-implementation.

**Alert delivery column** on the Incidents table: dispatch already recorded
`notified_at` / `suppressed_reason` on every incident; the list projection
now returns them and the UI renders Delivered (timestamp on hover), the
suppression reason as a badge (maintenance window / quiet hours / below
severity / channel disabled / no channel configured, en+ar), or an em dash
for no attempt yet.

### Phase 5 (round 2) — Playwright E2E scaffold (2026-11-04)

The unit/integration suites mock Supabase; this is the only suite that
exercises auth → session → workspace → page render against real services.
`@playwright/test` at the repo root (`npm run test:e2e`), config gated on
`E2E_BASE_URL` — every test self-skips without it, so CI runs the new `e2e`
job only when the repo variable points at a running stack, and a local run
never trips over it.

Three projects: `setup` logs in once through the real form and saves the
session to `e2e/.auth/user.json` (only when `E2E_EMAIL`/`E2E_PASSWORD` are
set — use a throwaway account, never a production workspace), `public` runs
the no-session specs (landing renders, login form present + empty-submit
stays put, unknown status slug shows not-found, CSP header actually served),
`authed` runs the core-loop specs against the saved session (dashboard,
domains, incidents toolbar incl. the CSV button, settings editor section).

Browser: bundled Chromium normally; `E2E_BROWSER_PATH` selects a system
Chromium-based binary (the dev box has no bundled browsers — Brave works:
`E2E_BROWSER_PATH=/opt/brave-bin/brave`). The public specs were smoke-run
against the built SPA through Brave: selectors, SPA fallback routing and the
project wiring all verified; CI failure traces upload as artifacts.

### CI-gate shakedown (2026-11-05)

The lint jobs landed with the launch-readiness pass and the first real runs
failed — three pre-existing errors that the local ritual never saw, because
the ritual used `eslint src` where CI runs `eslint .` (frontend: `public/`
and the root were never linted locally). Fixed: `theme-boot.js`'s empty
`catch (e) {}` (a comment satisfies no-empty; optional binding drops the
unused var), a duplicate `neq` key in the api-keys test mock (last-wins made
it harmless at runtime), and the dead DNS CNAME resolver left in public.js
when domainVerify took over ownership checks.

Plus one real find: **dispatch.oncall.test.js was date-dependent** — the
weekly rotation fixture with an implicit `now = new Date()` flipped the
expected on-duty member at the Nov 4→5 week boundary. `notifyIncident`
already took an injectable `now`; the test pins it now.

Both lint scripts are now part of the documented validation ritual verbatim
(`npm run lint` at the root and in frontend/ — `eslint .`, not `eslint src`).

### useApiQuery migration completed (2026-11-05)

The last three hand-rolled pages joined the shared hook, closing the
migration: **Domains** (combined domains+groups fetch; delete lands via
setData), **Dashboard** (the SSE stream now refreshes via
`refetch({ background: true })` — a new per-call option that skips the
loading flag so a live event no longer flashes the skeleton; locale switches
still re-fetch in the foreground), and **DomainDetail** (the domain +
baseline + uptime triple; the reset-baseline response writes its fresh
baseline straight into the page data).

Migration surfaced one latent bug: Dashboard's activity `useMemo` read
`locale` through formatDate without listing it — Arabic date labels on the
chart only updated on the next stats change. `locale` is in the deps now.

Every list/detail page in the app now fetches through one pattern; the only
hand-rolled remaining fetch is PublicStatusPage's (custom loading/not-found
states, by-host mode).

### Phase 1 — TanStack Query adopted (2026-11-06)

The homegrown `useApiQuery` hook is replaced by `@tanstack/react-query`
(v5.106, ~33 KB min into the vendor chunk; total JS 0.88 → 0.92 MB, still
half the 1.7 MB gate). `frontend/src/lib/queryClient.js` holds the
module-level client (staleTime 30s, retry 1, no refetch-on-focus) and the
`qk` key factory — **every key carries the workspace id**, so cross-
workspace staleness is structurally impossible. All 12 page call sites
migrated; `useApiQuery.js` deleted. PublicStatusPage stays hand-rolled.

What this fixes, beyond the cache itself:

- Back-navigation inside 30s renders cached rows instantly; the refetch is
  background (stale-while-revalidate), so the skeleton-on-every-navigation
  pattern is gone.
- `keepPreviousData` on Incidents/Invoices/AdminWorkspaces/AdminDomains/
  AdminIncidents: pagination and filter changes keep the current table on
  screen instead of flashing skeletons.
- Request sequencing is TanStack's problem now — rapid pagination clicks
  can no longer let an older response overwrite a newer one.
- **Workspace switching actually works**: `switchWorkspace` clears the cache
  (AuthContext), pages re-key under the new workspace id and refetch. Before
  this, the visible page kept rendering the previous workspace's data
  indefinitely. (The SSE stream needed no change — /api/events/stream
  subscribes to all the user's workspaces, so it was never stale.)
- SSE handlers invalidate their keys instead of refetching: live events
  refresh in the background with current data on screen — DomainDetail's
  full-page skeleton flash on every incident event is gone (it now matches
  what Dashboard already did).
- A failed refetch keeps the previous data visible (error + data coexist);
  the old hook blanked data on error.

Locale policy standardized: `t` is out of every query key — data is not
localized, rendered strings recompute at render (the [t] deps were making
Dashboard/Incidents/Maintenance tear down on language switch).

Tests: page tests mount through `renderWithProviders`
(src/test/queryTestUtils.jsx — fresh QueryClient per test, retry off);
api-mock factories carry `getActiveWorkspaceId` for the key factory; a new
contract test file (src/test/queryClient.test.jsx) pins staleTime cache
hits, workspace-scoped keys, clear()-on-switch, and error-keeps-data —
132 frontend tests total.

### Phase 2 — type surface: checkJs on 11 files (2026-11-06)

The checkJs include grew from 3 to 11 files (src/lib: integrityScore,
uptime, validate, domainVerify, oncall, eventBus; src/config: logger,
observability, plans, redis, supabase) — still advisory via `npm run
typecheck`, still `tsc --noEmit` with zero errors. eventBus's three exports
are now typed; the doc-debt findings were cleaned (dead prose JSDoc blocks
that tsc never read, one of which disagreed with the typed block on `req`'s
shape, in validate.js, uptime.js and observability.js).

**And it found a production bug on entry:** `src/lib/eventBus.js` did
`const { redis } = require('../config/redis')` — but config/redis exports
the ioredis INSTANCE directly, so the destructure bound `undefined` and
every `publishWorkspaceEvent` call died in its own catch. Worker → API SSE
event delivery has been silently dead in any real deployment (tests masked
it by mocking config/redis as `{ redis }`). The bus now requires the
instance the way every other consumer does, and `tests/unit/eventBus.test.js`
(6 tests) pins publish, unsubscribe semantics, malformed-payload tolerance
and throw-isolation — with the mock shaped like the real module so the
destructure cannot come back.

Routes/worker (5.6k/4.2k lines, zero JSDoc) remain out of scope by design.

### Phase 3 — second-region readiness (2026-11-06)

Everything the multi-region product needs that does NOT require the second
host. Migration 27 adds `probe_observations` (domain, type, region,
observed_at + window index) — the durable store that makes cross-HOST
corroboration possible, since each region's worker has its own memory. The
confirmation policy (regions.js) now records observations to memory AND the
DB, and reads the window from the DB merged with memory; a DB failure
degrades to memory-only (suspected, never a crash). Single-region
deployments confirm immediately with zero DB traffic — byte-identical to the
pre-region product, and the old regions contract tests hold.

**Routing keystone:** `WORKER_REGION` names which region a worker probes
from; the scheduler enqueues per region into region-suffixed queues
(`domain-checks:primary`, `domain-checks:fra`; the legacy unsuffixed name
stays for single-region stacks) and the worker consumes only its own
region's queue — a job labeled `fra` must execute from the fra vantage or
the label lies. The API's queue metrics sum across all configured regions.

`dns_change` now corroborates like downtime/defacement — GeoDNS answers
legitimately differ per region, so one region's observation is `suspected`
until REGIONS_CONFIRM_MIN agree (SSL/whois stay single-vantage
deliberately: certificate and registrar data are globally authoritative).
The suspected path `continue`s the sweep — one unresolved domain no longer
aborts the rest. Downtime incidents carry `response_ms` (probe latency from
the region's vantage) in details. `/metrics` gains a
`sentinel_region_info{region}` label; DEPLOYMENT.md gains the "Adding a
second region" runbook (deploy → CHECK_REGIONS both hosts → WORKER_REGION
per host → shared Supabase, per-host Redis).

Ops gotcha worth remembering: tests/setup.js loads `.env.example` as the
test environment, so every value in that file is ACTIVE in jest —
CHECK_REGIONS briefly turned the whole suite multi-region. The example now
keeps the region vars commented.

### Phases 1-4 — competitive parity plan (2026-11-08)

Four phases from the audit + Better Stack/Sentry research, one commit each:

**Phase 1 — the five broken shipped features, fixed** (`983c43c`). Double
opt-in was dead end-to-end (confirm token never persisted, email linked to a
nonexistent SPA route, no unsubscribe link anywhere): migration 28 adds
`confirm_token_hash`, subscribe persists it, confirm clears it one-time, and
real SPA routes exist for both links. Unsubscribe footers sign the subscriber
id statelessly (`src/lib/subscribeLinks.js` — the raw token can't be rebuilt
from its hash). Annual renewal charged the monthly price + 30 days — now
`cyclePrice`/`CYCLE_DAYS`. The lockout audit insert matched no schema columns
and was swallowed — migration 30 relaxes `record_id` for pre-auth events, the
insert matches, and the counter degrades fail-local. `receipt_url` (migration
29) is persisted by both billing writers. Subscribers got a surface: masked
roster + counts, delete, resend-confirmation (Better Stack API parity).

**Phase 2 — security + docs** (`8d155b0`). Outbound webhooks signed
`X-Sentinel-Signature: t=<ts>,v1=HMAC(secret,"t.body")` (Better Stack ships
unsigned; Sentry has no replay window — Sentinel beats both; migration 31,
secret shown once, rotated on URL change). Limiters on the five uncovered
routes + a 5-stream SSE cap per user. Lockout fail-local; groups UUID
validation; oncall roster derived from auth/profiles (not the request body),
workspace-checked, capped, owner/admin-readable; admin detail projects
explicit columns. THREAT_MODEL.md fully refreshed (old revision archived);
docs/API.md + a schema'd OpenAPI spec + README API section.

**Phase 3 — status page white-labeling** (`401f678`). Migration 32:
`status_pages.logo_url / brand_color / hide_powered_by`; the public page
renders the workspace brand (logo, page-scoped accent color, dynamic tab
title + favicon, removable footer) and dates in the visitor's locale.

**Phase 4 — billing + notifications UX** (this commit). Mid-cycle upgrades
credit the unused fraction of the current cycle (charge = max(0.1, newPrice −
credit); trial/free periods contribute nothing). Dunning exists: the renewal
cron now retries `past_due` workspaces daily, emails the owner on every
failure, and the Billing page's past_due state carries a Retry-payment button
— checkout learns the one same-tier exception that makes recovery possible
(it was impossible before). Cancel confirms before executing. ~10 hardcoded
English strings in Billing.jsx moved to catalogs (en/ar); the invoice badge
uses the same status vocabulary as the Invoices page. Incidents' delivery
column hides below md. Deferred with reason: per-item notification read state
(notifications use a workspace-level read watermark — per-row read_at needs a
column + API changes; the bell-level behavior is correct today).

### Phases 1-4 — performance stats + core missing items (2026-11-12)

**Phase 1 — the check-outcome time series** (`352ad82`). Migration 33 adds
`check_results` (one row per terminal check outcome, region + response_ms)
with a 90-day retention sweep; the worker records on every path and the probe
path finally carries prom metrics. `src/lib/checkStats.js` (typecheck-clean)
computes daily latency medians/p95 and — the honesty upgrade — uptime from
checks where **missing coverage is null, not 100%**: a worker outage no
longer renders as a perfect day. The public payload (both surfaces), v1
domain detail (OpenAPI schemas extended), the uptime route and DomainDetail
(Response-time chart) all expose the stats; status pages show the 24h median
beside the uptime bars. Also fixed: the SSRF-block path wrote a nonexistent
`error` column, silently failing that status write.

**Phase 2 — per-item notification reads** (`f42a416`). Migration 34
notification_reads (per user × incident, own-row RLS). The bell no longer
marks everything read on open: unread items carry the primary dot, clicking
marks that one and navigates, mark-all keeps the watermark. Retires the
twice-deferred item.

**Phase 3 — audit coverage + T-2** (`97b212c`). `auditChange` (fire-and-
forget) covers every previously-unaudited state change: admin plan flips,
billing checkout/cancel/reactivate/webhook activation, cron trial expiry/
cancellation/renewal. T-2 closed: httpCheck follows redirects manually (≤5
hops, each re-resolved through the SSRF blocklist and pinned); blocked
targets, over-long chains and bare 3xx are DOWN verdicts. Stale doc rows
corrected.

**Phase 4 — email deliverability** (`6afe679`). RFC 8058 one-click
List-Unsubscribe headers on subscriber copies, plain-text parts on every
email, and the SPF/DKIM/DMARC sending-identity runbook.

### Rust evaluation verdict + the three follow-throughs (2026-11-13)

The Rust-rewrite question was evaluated and REJECTED on the evidence: the
workload is I/O-bound orchestration with the heavy work outsourced to
Chromium, the scheduler ceiling (144k checks/day/region) sits comfortably
inside Node's envelope, and the real costs (BullMQ/Supabase/Puppeteer
ecosystem re-implementation, 541 tests to port, months of zero feature
progress at zero-customer stage) dwarf the benefit. The narrow win — PNG
decode + perceptual hash — already sits behind the `src/native/index.js`
seam, ready for a napi-rs addon IF profiling ever demands it. Three
follow-throughs shipped:

1. **Phase timings in the series.** Migration 35 adds http_ms/ssl_ms/page_ms/
   hash_ms to check_results; pageCheck measures capture and decode+hash
   internally, the worker measures SSL, and the phases persist on every
   outcome. v1 /domains/:id returns 24h phase medians (`phases`), and
   DomainDetail's Response-time card renders the breakdown — "which phase
   eats the check budget" is now a data question.
2. **Deploy/merge readiness.** scripts/apply-migrations.sh — idempotent
   (migration_log table), one transaction per file, stops on failure,
   --status mode; DEPLOYMENT.md points at it. PR #5 verified MERGEABLE with
   24 commits; the only red is the account-level Actions block.
3. **checkJs expands to the policy core.** notificationPolicy.js and
   prefsValidation.js join the typecheck (12 files, still advisory, zero
   errors) — types/vendor.d.ts stubs the untyped vendors so tsc doesn't
   wander into nodemailer's JS. The mail-transport files (~105 implicit-any
   params) are the documented next step. checkJs caught one real guard on
   entry: an unresolvable weekday in a weekly maintenance window now
   suppresses nothing instead of crashing the policy.

### CI green (2026-11-13)

The Actions billing block lifted; the first real CI run on the branch caught
four lint errors the local ritual had masked (validation commands piped lint
through `tail -1`, hiding eslint's exit code): duplicate page_ms/hash_ms keys
from a double-applied patch, incident-scope names in the recovery email's
text part, and two dead imports — fixed in `47f8203`, and the ritual now runs
with explicit exit checks. Backend + Frontend + Docker all **success** — the
first fully green CI run on `feat/roadmap-completion` (E2E correctly skips
without an E2E_BASE_URL variable).

### Stack-CVE awareness (2026-11-13) — the post's thesis, built

The plan from the CSaaS-market post: fingerprint each monitored site's
software stack, match it against the CISA KEV catalog, and alert the agency
when a client's site runs something actively exploited. Three commits:

1. **`f75ac42` — fingerprinting.** Migration 36 adds `domains.stack_baseline`
   (versioned JSONB), the global `advisories` table and widens the incident
   vocabulary with `vulnerable_stack`. `src/worker/stackFingerprint.js`
   extracts the profile from data the check pipeline already captures —
   response headers + rendered HTML, zero extra requests. Unrecognisable
   sites have no profile (distinguishable from checked-and-clean).
2. **`481304e` — feed + matcher + incident.** `stackMatch.js` (pure) encodes
   the noise policy: KEV match = incident (even version-less, honest
   `matchedVersion: null`); non-KEV high/critical = advisory tier; below high
   ignored. `cveFeed.js` polls KEV daily, enriches fresh entries with NVD
   version ranges (paced to the unauthenticated tier), idempotent upserts,
   de-list demotion, hourly in-memory cache for the per-check matcher.
   Incident wiring follows the dns_change template: open on new KEV match,
   resolve into a recovery when the version leaves the profile. The FULL
   vocabulary fan-out landed (25 touchpoints per the audit checklist), with
   the drift repair riding along: heartbeat_missed joined
   AUTO_RESOLVING_TYPES (the audit's live leak — its resolve call returned
   resolved:false without the set membership).
3. **`0110ec9` — agency surfaces.** DomainDetail's Stack-security card (the
   fingerprint + open KEV matches + the advisory tier), a
   VulnerableStackEvidence view (CVE links to the KEV catalog, matched
   component/version, fix hint), and a per-domain stack section in the
   client PDF report (en/ar).
