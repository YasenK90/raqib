# Current State — Sentinel (Defacement & Uptime Monitor)

> Snapshot updated **2026-08-13** on branch `feat/ui-redesign` (55 commits ahead of `main`).
>
> **Backend:** 45 endpoints across 10 route files, 0 stubs/TODOs. Lint clean. 11 Jest suites — 89 pass / 17 fail (all 17 are a known baseline, see Testing).
> **Frontend:** complete rebuild in the "dossier" design language (navy/gold, shadcn/Radix, 3-font system). 19 routes, 31 UI primitives/composites. Public marketing landing page at `/`. Full en/ar i18n with RTL. `npm run build` and `npm run lint` both pass. 10 Vitest files — 34/34 pass.
> **Infra:** Docker Compose (redis + api + worker + frontend + caddy), GitHub Actions CI, Pino logging.
> **Top blockers:** (1) production deployment still not provisioned; (2) CI is red because `npm test` runs the 17 known-failing tests; (3) `db/schema.sql` is stale and README points new installs at it; (4) backend i18n is a 1-string stub while the UI already offers an Arabic notification-language setting.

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
| Baseline management | Done | View (any member) + reset (owner/admin). Screenshot to Supabase Storage `baselines/{workspace}/{domain}/{ts}.png`. Auto-baseline on first check. |
| Auth | Done | Email/password + Google OAuth, forgot-password, refresh. Bearer tokens. `?redirect=` preserved through the invite flow. |
| Per-user profile prefs | Done | `profiles` table + `PATCH /api/auth/profile` — currently carries `locale` only. |
| Admin panel | Done | Platform stats, workspace list/detail/edit, all-domains, all-incidents. Email allowlist via `ADMIN_EMAILS`. |
| Audit logs | Done | Trigger-based immutable log on domain changes, workspace-scoped. |
| Rate limiting | Done | Redis token bucket (atomic Lua) with in-memory fallback. Strict 5/min on auth/billing/invites/checks, standard 100/min elsewhere. |
| Security headers | Done | Helmet CSP, strict CORS, HSTS, COEP/COOP/CORP, X-Frame-Options, SSRF blacklist. |
| Notification feed API | **Orphaned** | `GET /api/notifications` + `PUT /api/notifications/read` still work, but the frontend NotificationBell was **not carried over** in the redesign. No UI consumes them today. |

### Detection engine

| Area | Status | Notes |
|---|---|---|
| BullMQ queue | Done | `domain-checks`, 2 retries, 5s backoff, completed/failed cleanup policies. |
| Scheduler | Done | `*/5 * * * *` (`MONITOR_CRON`), filters to `trialing`/`active` workspaces, priority 1 for prior failures, runs once on boot. |
| HTTP uptime check | Done | GET, 15s timeout, double-tap retry (30s) before confirming downtime. |
| SSL check | Done | TLS handshake, expiry extraction, 14-day warning. |
| Screenshot capture | Done | Puppeteer headless 1280×720, blocks media/fonts, shared browser, graceful cleanup. |
| Perceptual hashing | Done | C++ addon (64-bit average hash, Hamming distance) with JS fallback. |
| Defacement detection | Done | Variance threshold (default 40%) against stored baseline. |
| Incident logging | Done | downtime / defacement / ssl_expiry / ssl_warning + severity; screenshots to `incidents/…`. |
| WhatsApp alerts | Done | Meta Cloud API, screenshot + caption (Dubai TZ). |
| Per-incident email | Done | Nodemailer SMTP, fires on downtime (high) and defacement (critical), failures logged not thrown. |
| Weekly PDF report | Done | PDFKit + Nodemailer, white-labeled per workspace, Monday 09:00 Dubai. |
| SSRF protection | Done | IPv4/IPv6 blacklist + DNS resolution validation on domain create, on-demand check, baseline reset. |
| Alert localization | **Missing** | No alert path reads `workspace.locale`. Emails, WhatsApp captions and PDFs are English-only. |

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
| Accessibility | Partial | Focus-visible gold rings, `aria-label` on icon-only controls, labelled form fields, `prefers-reduced-motion` gate. **Regression:** the skip-to-content link was dropped in the redesign — `<main id="main-content">` exists with nothing pointing at it. |

### Infrastructure

Multi-stage Docker builds for API (node:20-alpine + Chromium, non-root, `/health` healthcheck) and frontend (Vite → nginx:1.27-alpine, SPA fallback, gzip, asset caching). Compose runs 5 services: `redis`, `api`, `worker`, `frontend`, `caddy` (automatic Let's Encrypt TLS, `/api/*` and `/health` proxied to Express, everything else to Nginx). Pino structured logging with per-component child loggers. `LOCAL_DEPLOYMENT_GUIDE.md` covers both Docker and direct-execution paths. `THREAT_MODEL.md` documents the security posture.

### Testing

| Suite | Files | Result |
|---|---|---|
| Backend unit | 4 — auth middleware, rate limiter, SSRF, i18n | see below |
| Backend integration | 4 — auth, domains, health, i18n locale | see below |
| Backend security | 3 — IDOR, rate limit, SSRF | see below |
| Frontend (Vitest + Testing Library) | 10 — LocaleContext ×3, catalogs, bidi, fonts, i18n policy, no-hardcoded-strings, typography, sanity | **34/34 pass** |

Backend total: **106 tests, 89 pass, 17 fail** in 4 suites (`unit/rateLimiter`, `security/ratelimit`, `unit/ssrf`, `integration/auth`). These are a **known baseline, not regressions** — 15 of them come from the rate-limiter in-memory-fallback work (the suites mock the redis module without a `status` property, so the real path never runs; the fix is `status: 'ready'` in the mocks), and 2 predate it.

---

## What's Missing

### P0 — blockers

| Gap | Impact | Effort |
|---|---|---|
| Production deployment | Docker/Compose/Caddy are all ready but nothing is provisioned: no host, domain, TLS, or production env vars. Still the sole barrier to first MRR. | Medium |
| CI is red | `.github/workflows/ci.yml` runs `npm test`, which fails on the 17 baseline tests, so every push fails. Either fix the four suites (mock `status: 'ready'`) or the pipeline stays permanently ignored. | Small |
| `db/schema.sql` is stale and README points at it | `db/schema.sql` + `db/migrations/` still describe the pre-rename world (`clients`, no `groups`, no `profiles`). The canonical schema is `supabase/migrations/`. A new install following the README today gets a schema the code cannot run against. | Small — delete or clearly deprecate `db/`, repoint the README. |

### P1 — correctness / promise gaps

| Gap | Impact | Effort |
|---|---|---|
| Backend i18n is a 1-string stub | `src/i18n/catalogs/en.js` holds 3 keys and exactly one route (`groups.fetchFailed`) calls `t()`; ~114 raw error strings remain. Meanwhile Settings exposes a "notification language" control and `contentLanguage` middleware negotiates a locale — the plumbing is in place, the content is not. | Medium |
| Alerts are English-only | No alert path reads `workspace.locale`, so an Arabic workspace still receives English email/WhatsApp/PDF. This is what the Settings control actually promises. | Medium |
| Notification feed UI dropped | Two working endpoints have no consumer since the NotificationBell was not rebuilt. Either restore it in the dossier Layout or retire the endpoints. | Small |
| Skip-to-content link dropped | Keyboard/screen-reader users can no longer bypass the sidebar; `#main-content` is an orphan target. | Trivial |
| Uncommitted dependency bump | `package.json`/`package-lock.json` carry an uncommitted upgrade (node-cron 3→4, nodemailer 8→9, added `thread-stream`). Tests and lint pass with it, but it is undeclared work sitting in the working tree. | Trivial — commit or revert. |
| Unused dependency | `next-themes` is in `frontend/package.json` but `ui/sonner.jsx` explicitly notes the app has no theme provider. | Trivial |
| Frontend tests absent from CI | `frontend/npm test` (Vitest) is never invoked by the pipeline; only lint and build run. | Trivial |
| No code splitting | Single 1.15 MB / 333 KB gzip JS chunk (Recharts + all Radix in the entry bundle); Vite warns on every build. | Small — lazy-load charts and admin routes. |

### P2 — growth & polish

| Gap | Value | Effort |
|---|---|---|
| Content-based detection (HTML diffing) | Catches defacements that don't change pixels. | Medium |
| Maintenance windows | Suppress alerts during scheduled deploys — top roadmap ask. | Medium |
| Alert preferences / escalation rules | Per-domain, per-severity channel routing. | Medium |
| Slack / Telegram channels | Beyond WhatsApp. | Small per channel |
| CSV / on-demand report export | Enterprise expectation. | Small |
| Screenshot retention policy | Storage grows unbounded. | Small |
| Worker heartbeat / health monitoring | Ops visibility into the queue. | Small |
| Component/page-level frontend tests | Current suite tests i18n and design policy, not page behaviour. | Medium |
| Light theme | Dark-only today; no tokens exist for a second theme. | Medium |
| DNS / WHOIS monitoring | Hijacking detection. | Large |
| Multi-region checks | Fewer false positives. | Large |

---

## Schema

Canonical: **`supabase/migrations/`** — `00000000000001_base_schema.sql`, `…02_notification_read_tracking.sql`, `…03_grants.sql`, `…04_fix_rls_recursion.sql`.

Tables (9): `workspaces`, `memberships`, `groups`, `domains`, `incident_logs`, `invoices`, `invitations`, `audit_logs`, `profiles`.

RLS enabled on every table; policies use the `(select auth.uid())` subselect pattern for per-query evaluation. Triggers: `on_auth_user_created`, `trg_domain_audit`, plus `updated_at` triggers per table. Storage buckets: `baselines`, `incidents` (both private, 5 MB, png/jpeg).

`db/schema.sql` and `db/migrations/002–006` are **historical only** and describe the pre-rename schema. Do not apply them.

---

## API Surface

| Prefix | Endpoints | Auth | Notes |
|---|---|---|---|
| `/health` | 1 | none | Health check |
| `/api/auth` | 9 | mixed | signup, login, logout, forgot-password, refresh, me, workspaces, update-workspace, update-profile |
| `/api/billing` | 7 | mixed | plans (public), current, checkout, webhook (unauthenticated, signature-verified), cancel, reactivate, invoices |
| `/api/groups` | 5 | auth + workspace | Full CRUD |
| `/api/domains` | 7 | auth + workspace | CRUD + on-demand check + uptime history |
| `/api/baselines` | 2 | auth + workspace | View (member), reset (owner/admin) |
| `/api/incidents` | 2 | auth + workspace | List + stats |
| `/api/notifications` | 2 | auth + workspace | List recent + mark all read (**no UI consumer**) |
| `/api/workspaces/:id/invites` | 3 | auth + owner/admin | Create, list, revoke |
| `/api/invites/accept` | 1 | auth | Token-based accept |
| `/api/admin` | 6 | auth + admin email | Stats, workspaces (list/get/patch), domains, incidents |

**Total: 45 endpoints across 10 route files.**

---

## Summary

The product loop is complete end to end: sign up → optionally group domains → add domains → the BullMQ worker checks on schedule → detects downtime, defacement, and SSL problems → logs incidents with screenshots → sends WhatsApp and email alerts plus a weekly PDF → full Tap Payments billing lifecycle. Multi-tenant isolation rests on membership-based RLS and is intact after the workspace/groups renames.

The `feat/ui-redesign` branch (55 commits, unmerged) is a complete visual and linguistic rebuild: dossier design system, 19 routes, a public landing page, and full Arabic/RTL support with policy tests to keep it that way. Build and lint are green on both sides; the frontend suite is fully green; the backend suite carries 17 long-standing failures concentrated in the rate-limiter mocks.

Three things are worth doing before merge, and none are large: fix the four failing suites so CI means something, deprecate `db/schema.sql` and repoint the README, and close the two redesign regressions (notification bell, skip link). The one genuine product gap is that the Arabic story stops at the browser — backend errors and all outbound alerts are still English despite a settings control that implies otherwise.
