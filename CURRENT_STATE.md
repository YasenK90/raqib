# Current State — Sentinel (Defacement & Uptime Monitor)

> Snapshot updated **2026-08-15**.
>
> **Open for review: [PR #2](https://github.com/YasenK90/defacement-monitor/pull/2)** —
> 14 commits on `feat/incident-integrity`, all three CI jobs green, **not merged**. It
> carries four P1 sub-projects: incident lifecycle and evidence persistence, DOM content
> detection, the incident evidence UI, and alert suppression and routing. Everything below
> describes the tree with that branch applied. `main` currently has none of it.
>
> **Backend:** 52 endpoints across 11 route files, 0 stubs/TODOs. Lint clean. Fully localised (en/ar) API surface and alerts. **338/338 tests pass across 26 suites.**
> **Frontend:** complete rebuild in the "dossier" design language (navy/gold, shadcn/Radix, 3-font system). 20 routes, 36 UI primitives/composites. Public marketing landing page at `/`. Full en/ar i18n with RTL. Build and lint pass. **69/69 tests pass across 14 files.**
> **Infra:** Docker Compose (redis + api + worker + frontend + caddy), GitHub Actions CI green, Pino logging. Local Supabase now runs storage (`storage.enabled = true`) — it was off, which is why the screenshot bucket bug survived so long.
> **Deployment:** not provisioned. Runbook at [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md). Provisioning now includes `npm run setup:storage`.
> **Top blocker:** the `service_role` key that was committed in `.env.example` must be
> rotated before launch. The file is scrubbed to placeholders now, but git history still
> holds the value and that key bypasses RLS entirely — see P0 below.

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

Multi-stage Docker builds for API (node:20-alpine + Chromium, non-root, `/health` healthcheck) and frontend (Vite → nginx:1.27-alpine, SPA fallback, gzip, asset caching). Compose runs 5 services: `redis`, `api`, `worker`, `frontend`, `caddy` (automatic Let's Encrypt TLS, `/api/*` and `/health` proxied to Express, everything else to Nginx). Pino structured logging with per-component child loggers. `LOCAL_DEPLOYMENT_GUIDE.md` covers both Docker and direct-execution paths. `THREAT_MODEL.md` documents the security posture.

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
| Caddy cannot issue TLS as shipped | `Caddyfile` opens a hostname-less `:80` block and compose maps only `80:80`. Caddy's automatic HTTPS needs a real hostname in the site address, so the stack serves plain HTTP and never requests a certificate. | Trivial — runbook Step 3 gives the exact diff |

### P1 — correctness / promise gaps

| Gap | Impact | Effort |
|---|---|---|
| `db/` is stale but still present | `db/schema.sql` + `db/migrations/` describe the pre-rename schema. The README and runbook both warn against them, but leaving them in the tree invites a wrong `psql` run. | Trivial — delete or move under `docs/history/`. |
| Unused dependency | `next-themes` is in `frontend/package.json` but `ui/sonner.jsx` explicitly notes the app has no theme provider. | Trivial |
| No code splitting | Single ~1.15 MB / 333 KB gzip JS chunk (Recharts + all Radix in the entry bundle); Vite warns on every build. | Small — lazy-load charts and admin routes. |
| Node 20 is EOL | CI pins it, `Dockerfile` uses `node:20-alpine`, `engines` says `>=20`. Maintenance ended April 2026. Bumping to 22 LTS touches base images and the engines field. | Small, but a platform decision worth timing deliberately. |
| Weekly PDF is English-only | Deliberate — see Alert localization above. Revisit only if Arabic PDFs are asked for; it needs an embedded TTF plus shaping plus bidi. | Medium |

### P2 — growth & polish

Four items that were on this list are now built and described above: content-based
detection, maintenance windows, alert preferences, and the worker heartbeat. What remains:

| Gap | Value | Effort |
|---|---|---|
| **Escalation rules** | Re-notify or escalate an incident nobody has acknowledged after N minutes. The dispatcher it needs now exists; this is a scheduled sweep over open unacknowledged incidents plus `escalation_level` / `last_notified_at`. The natural completion of the alerting story. | Medium |
| **Slack / Telegram channels** | Beyond email and WhatsApp. Now an addition to one `fanOut` in `src/alerts/dispatch.js` rather than a fourth copy of the send logic. Worth pairing with extending WhatsApp beyond defacement, which is still the only message that channel sends. | Small per channel |
| **Screenshot retention policy** | Storage grows unbounded, and screenshots persist for the first time as of PR #2, so this is newly real rather than theoretical. Incident screenshots should age out; baselines must never be swept — which is why they live in separate buckets. | Small |
| Per-domain alert overrides in the UI | The API accepts `alert_prefs` on a domain and the policy layer merges it over the workspace, but nothing exposes it. An agency with one noisy client will want this first. | Small |
| CSV / on-demand report export | Enterprise expectation. | Small |
| Light theme | Dark-only today; no tokens exist for a second theme. | Medium |
| Broader page-level frontend tests | The suite now covers the maintenance form, incident evidence rendering, the notification bell and the skip link, alongside the i18n and design-policy guards — but most pages still have no behavioural test. | Medium |
| DNS / WHOIS monitoring | Hijacking detection. | Large |
| Multi-region checks | Fewer false positives. | Large |

---

## Schema

Canonical: **`supabase/migrations/`** — `00000000000001_base_schema.sql`, `…02_notification_read_tracking.sql`, `…03_grants.sql`, `…04_fix_rls_recursion.sql`, `…05_incident_lifecycle.sql`, `…06_content_baseline.sql`, `…07_alert_suppression.sql`.

Tables (10): `workspaces`, `memberships`, `groups`, `domains`, `incident_logs`, `invoices`, `invitations`, `audit_logs`, `profiles`, `maintenance_windows`.

`incident_logs` carries lifecycle state: `status` (open/acknowledged/resolved), `resolution` (recovered/accepted/false_positive), `acknowledged_at`, `acknowledged_by`, `last_seen_at`, `occurrence_count`. `CHECK` constraints keep `status` and `resolved_at` from drifting, and `idx_incidents_one_open` is a partial unique index on `(domain_id, type) WHERE status <> 'resolved'` — an index rather than an application guard because `MAX_CONCURRENT_CHECKS` defaults to 5 and an on-demand check can race a scheduled one. Screenshot columns store paths (`screenshot_path`, `baseline_screenshot_path`), not URLs.

Storage buckets `baselines` and `incidents` (both private, 5 MB, png/jpeg) are provisioned by `npm run setup:storage`, **not** by a migration: `storage.buckets` has no stable column set to write against — `public` / `file_size_limit` / `allowed_mime_types` are added by the storage service's own migrations and are absent in a stack running an older storage version or none at all, which is exactly where a bad INSERT would land.

Because the Jest suite mocks Supabase and has no real-database harness, the lifecycle constraints are asserted by `scripts/verifyIncidentLifecycle.sql` — 10 invariants inside a rolled-back transaction.

RLS enabled on every table; policies use the `(select auth.uid())` subselect pattern for per-query evaluation. Triggers: `on_auth_user_created`, `trg_domain_audit`, plus `updated_at` triggers per table.

`db/schema.sql` and `db/migrations/002–006` are **historical only** and describe the pre-rename schema. Do not apply them.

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
| `/api/notifications` | 2 | auth + workspace | List recent + mark all read (**no UI consumer**) |
| `/api/workspaces/:id/invites` | 3 | auth + owner/admin | Create, list, revoke |
| `/api/invites/accept` | 1 | auth | Token-based accept |
| `/api/admin` | 6 | auth + admin email | Stats, workspaces (list/get/patch), domains, incidents |

**Total: 52 endpoints across 11 route files.**

---

## Summary

The product loop is complete end to end: sign up → optionally group domains → add domains → the BullMQ worker checks on schedule → detects downtime, defacement, and SSL problems → logs incidents with screenshots → sends WhatsApp and email alerts plus a weekly PDF → full Tap Payments billing lifecycle. Multi-tenant isolation rests on membership-based RLS and is intact after the workspace/groups renames.

The dossier redesign is merged and pushed, CI passes on all three jobs, and both suites are green — 141/141 backend, 45/45 frontend. The two regressions the redesign left behind are closed: the notification bell is back (now on Radix DropdownMenu, mounted once per viewport) and the skip-to-content link is the first focusable element again. Onboarding was shortened too: a new user gets a first-run card under the page title instead of an empty dashboard with its only CTA three sections down, and that CTA deep-links straight into the add-domain form.

Two operational gaps closed since: the frontend's 45 tests now gate CI (they previously ran nowhere), and the worker publishes a liveness heartbeat — `GET /health/worker` returns 503 once it goes stale, which is the one alert worth wiring before customers arrive, since every other failure shows up in the UI but a dead worker does not.

What stands between here and paying customers is deployment, and it is now written down rather than improvised — [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) covers host provisioning, the Supabase checklist, the Caddy changes needed for TLS to work at all, every env var, and a numbered end-to-end verification of the payment → monitoring → alert path against real services. Two things in it are not optional: **rotate the `service_role` key that was committed in `.env.example`** (the file is scrubbed now, but git history keeps the value), and fix the `Caddyfile`/compose port mapping, because as shipped Caddy serves plain HTTP and will never request a certificate.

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
