# Current State — Defacement Monitor

> Snapshot updated 2026-03-08 (verified via full codebase scan + file-level grep audit).
>
> Backend: feature-complete (44 endpoints across 10 route files, 0 stubs/TODOs). 7 test files (3 unit, 3 integration, 1 setup).
> Frontend: 17 pages total — 13 on Tailwind v4 design system + shared UI component library, 4 admin pages on legacy CSS (`glass-panel`, `stat-card`, `badge badge-*`, `btn btn-*`, `form-input`, `page-header`). Legacy CSS (~740 lines in `index.css`) kept for admin backward compat.
> Infra: Docker multi-stage builds (api + worker + nginx), Docker Compose (3 services), GitHub Actions CI (lint, test, build, docker). ESLint 9 flat config for both.
> Blocker: production deployment is the sole P0.

---

## What's Implemented

### Multi-Tenant Workspace Architecture

| Area | Status | Notes |
|------|--------|-------|
| Workspaces (formerly agencies) | Done | Auto-provisioned via DB trigger on Supabase signup. Billing fields, plan tier, trial tracking. |
| Memberships RBAC | Done | owner/admin/member roles. All RLS policies use memberships table. |
| Team invitations | Done | 4 endpoints: create (`POST`), list (`GET`), revoke (`DELETE`), accept (`POST /api/invites/accept`). 64-char crypto token, 7-day expiry, auto-cleanup of expired tokens. Owner/admin gated (admins can only invite members). Email-match enforcement on accept. Frontend: `/team` page with invite modal (email + role form, copy-link UI), pending/expired invite lists with revoke, accept page at `/invite?token=...` with login/signup redirect flow. |
| Clients CRUD | Done | Full API + frontend. Cascade delete to domains. |
| Domains CRUD | Done | Full API + frontend. Unique per workspace. Plan-based domain limits + check interval enforcement. |
| On-demand domain check | Done | `POST /api/domains/:id/check` — SSRF-validated, priority-1 BullMQ job, returns job ID (202 Accepted). Frontend: "Check Now" button on domain detail page with loading spinner and auto-refresh. |
| Incidents list + stats | Done | Paginated, filterable. Dashboard stats (uptime %, breakdown, 14-day activity chart). |
| Auth (email/password + Google OAuth) | Done | Signup, login, logout, forgot-password, token refresh. Bearer token auth. Invite acceptance is post-signup (no auto-join on signup). Login/signup support `?redirect=` for invite flow. |
| Admin panel | Done | Platform-wide stats, workspace list/detail/edit, domain list, incident list. Email-based admin check. |
| Audit logs | Done | Trigger-based immutable log on domain changes. Workspace-scoped. |
| Rate limiting | Done | Redis-backed token bucket (Lua atomic). Strict (5/min) on billing + invites, standard (100/min) elsewhere. |
| Security hardening | Done | Helmet CSP, strict CORS, HSTS, COEP, COOP, CORP, X-Frame-Options, SSRF blacklist. |
| In-app notification feed | Done | `GET /api/notifications` — 20 most recent incidents for active workspace with per-user unread count. `PUT /api/notifications/read` — marks all as read by updating `memberships.notification_read_at`. Migration 006 added `notification_read_at` to memberships. Frontend: NotificationBell component in AppLayout header with red dot for unread, dropdown list with type badges, domain hostname, relative timestamps, click-to-navigate to domain detail. Polls every 60s. Optimistic mark-as-read on dropdown open. |
| Historical uptime chart | Done | `GET /api/domains/:id/uptime` — 30-day daily uptime history aggregated from `incident_logs` downtime events. Handles multi-day incidents, unresolved incidents (treated as ongoing). Frontend: "30-Day Uptime History" Card on domain detail page with custom Tailwind bar chart (color-coded: green 100%, yellow-green minor dips, red <99%), average uptime Badge, day labels. |

### Billing & Subscription

| Area | Status | Notes |
|------|--------|-------|
| Plan definitions | Done | Starter (free/10 domains), Professional ($49/50), Enterprise ($149/200). Centralized in `plans.js`. Public `GET /api/billing/plans`. |
| Checkout (Tap Payments) | Done | Charge creation with 3DS, saved cards, redirect flow. |
| Webhook handler | Done | Verifies charge with Tap API, activates workspace, creates invoice. Raw body parsing for signature. |
| Billing state endpoint | Done | `GET /api/billing/current` — full subscription state, plan details, payment method status. |
| Upgrade flow | Done | Immediate charge via Tap. |
| Downgrade scheduling | Done | Sets `pending_plan_tier`, applies at period end. |
| Cancellation | Done | `POST /api/billing/cancel` — `cancel_at_period_end` flag. `POST /api/billing/reactivate` to undo. |
| Invoice history | Done | `GET /api/billing/invoices` — paginated (page/limit). Frontend: dedicated `/billing/invoices` page with paginated table, status badges, receipt download links. |
| Trial expiry cron | Done | Hourly — flips expired trials to `past_due`. |
| Auto-renewal cron | Done | Daily 3AM Dubai — charges saved card or marks `past_due`. |

### Defacement Detection Engine

| Area | Status | Notes |
|------|--------|-------|
| BullMQ job queue | Done | `domain-checks` queue. 2 retries, 5s fixed backoff. Cleanup: complete after 1h/1000, failed after 24h/5000. |
| Scheduler | Done | `*/5 * * * *` cron (configurable via `MONITOR_CRON`). Filters by subscription status (`trialing`/`active`). Priority-based: failures get priority 1, normal gets 5. Runs once on startup + on schedule. |
| HTTP uptime check | Done | GET with 15s timeout. |
| Double-tap retry | Done | 30s delay before confirming downtime. |
| SSL certificate check | Done | TLS handshake, expiry extraction, 14-day warning threshold. |
| Screenshot capture | Done | Puppeteer headless, 1280x720, blocks media/fonts, shared browser, graceful cleanup. |
| Perceptual hashing | Done | C++ native addon (64-bit average hash, Hamming distance). JS fallback for dev. |
| Defacement detection | Done | Variance threshold (default 40%). Compares against stored baseline. |
| Baseline management | Done | `GET /api/baselines/:domainId` (any member) — returns hash, screenshot URL, set_at. `POST /api/baselines/:domainId/reset` (owner/admin) — captures fresh screenshot, computes hash, uploads to Supabase Storage at `baselines/{workspace}/{domain}/{ts}.png`. Auto-baseline on first check in processor. Migration 004 added `baseline_screenshot_url` + `baseline_set_at` to domains. Frontend: Baseline card on domain detail page with screenshot preview, hash, capture date, and role-gated "Reset Baseline" button. |
| Incident logging | Done | Types: downtime, defacement, ssl_expiry, ssl_warning. Severity levels. Screenshots uploaded to `incidents/{workspace}/{domain}/{ts}.png`. |
| WhatsApp alerts | Done | Meta Cloud API. Screenshot + caption with domain, variance, timestamp (Dubai TZ). |
| Email alerts per-incident | Done | `src/alerts/incidentEmail.js`. Nodemailer SMTP (reuses PDF report transport config). Fires on downtime (high) and defacement (critical) in `processor.js`. HTML template with severity-colored header, domain URL, type, severity, details, timestamp (Dubai TZ), screenshot, and "View in Dashboard" CTA. Try/catch wrapped — failures log but never crash the worker. |
| PDF weekly reports | Done | PDFKit generation, Nodemailer SMTP. White-labeled per workspace. Monday 9AM Dubai. |
| SSRF protection | Done | IPv4/IPv6 blacklist, DNS resolution validation. Applied to domain creation, on-demand checks, and baseline reset. |

### Infrastructure

| Area | Status | Notes |
|------|--------|-------|
| Structured logging | Done | Pino with child loggers per component. Pretty-print in dev, JSON in prod. |
| Workspace middleware | Done | `requireWorkspace` (X-Workspace-Id header) + `requireRole` gate. `requireAdmin` (email-based). |
| Legacy monitor | Kept | `npm run worker:legacy` — single-process cron loop. Superseded by BullMQ processor. |
| Workspace list endpoint | Done | `GET /api/auth/workspaces` — returns all workspaces user belongs to with role. Added for workspace switcher. |
| Docker containerization | Done | Backend: multi-stage `node:20-alpine` with Puppeteer/Chromium, non-root `sentinel` user, `/health` healthcheck. Frontend: multi-stage Vite build → `nginx:1.27-alpine` with SPA fallback, gzip, asset caching, API reverse proxy. `.dockerignore` for both. |
| Docker Compose | Done | 3 services: `api` (Express + crons), `worker` (BullMQ processor), `frontend` (Nginx). Shared `sentinel` bridge network. Health checks on api + frontend. Env via `.env` file. |
| CI/CD pipeline | Done | `.github/workflows/ci.yml` — runs on push/PR to `main`. 3 jobs: backend (install, lint, test), frontend (install, lint, build), docker (build both images). |
| ESLint | Done | Backend: `eslint.config.js` (ESLint 9 flat config, recommended rules, CommonJS + test globals). Frontend: `frontend/eslint.config.js`. Both CI lint steps functional. |

### Frontend

| Area | Status | Notes |
|------|--------|-------|
| Design system | Done | Tailwind CSS v4 via `@tailwindcss/vite`. DM Sans (display) + Inter (body). Indigo/violet brand palette, deep slate surfaces, semantic colors. Custom `@theme` tokens for radii, shadows, transitions. |
| UI component library | Done | `src/components/ui/` — Button (primary/secondary/ghost/danger/outline, sm/md/lg, loading state), Card (Header/Body/Footer), Badge (6 variants + dot). Barrel export. |
| AppLayout | Done | Responsive sidebar (fixed desktop, slide-out mobile with backdrop + body scroll lock). Top header with WorkspaceSwitcher (real data, multi-workspace support, localStorage persistence, triggers dashboard re-fetch on switch) + NotificationBell (unread dot, dropdown with recent alerts, click-to-navigate, 60s polling, optimistic mark-as-read) + TrialBanner (fetches billing state from API, auto-calculates days, urgent styling ≤3 days, CTA links to `/billing`). Brand: "Sentinel." User footer with avatar + sign out. |
| Login / Signup / Forgot Password | Migrated | Tailwind design system. Split-panel layout (hero + form), responsive (hero hides on mobile). Button component, inline Tailwind inputs, gradient text, brand glow orbs. `?redirect=` param preserved. |
| Dashboard | Migrated | Card components for stat cards (accent bar, icon bg), CardHeader/CardBody for activity chart and recent alerts. Badge with dot for incident types. Button for CTAs. Standard Tailwind responsive grid. |
| Domains page | Migrated | Card for table wrapper, Badge (success/danger/warning/neutral + dot) for status, Button/IconButton for actions. Tailwind table styling. Modal with inline Tailwind inputs. |
| Domain detail | Migrated | Card/Badge/Button. Incident timeline with severity badges, status overview, SSL certificate card, baseline management card, "Check Now" button, 30-day uptime history bar chart. |
| Clients page | Migrated | Card with hover for client grid, Badge for domain count, IconButton for delete (hover reveal via group). Tailwind modal with inline inputs. |
| Incidents page | Migrated | Card for filters and table, Badge with variant mapping for type (dot) and severity. Button for pagination. Tailwind table with hover rows. |
| Settings page | Migrated | Card/CardHeader/CardBody/CardFooter for form layout. Button with loading state. Inline Tailwind inputs. Success/danger feedback alerts. |
| Billing page | Done | Full plan comparison grid, upgrade/downgrade modals, cancel/reactivate, subscription status bar. Tap Payments checkout redirect. |
| Invoice history page | Done | Paginated table with status badges and receipt downloads. |
| Team page | Done | Membership display, invite modal, pending/expired lists, role-gated. |
| Accept invite page | Done | Token-based accept with login/signup redirect. |
| Auth context + protected routes | Done | Bearer token injection, route guards. Workspace switching with `X-Workspace-Id` header injection, `localStorage` persistence, multi-workspace support. `membership` object exposed for role checks. |
| Admin pages | Legacy CSS | 4 pages in `pages/admin/` (AdminDashboard, AdminAgencies, AdminDomains, AdminIncidents). Use `glass-panel`, `stat-card`, `badge badge-*`, `btn btn-*`, `form-input`, `page-header`. Do NOT import from `components/ui/`. Render correctly only because ~740 lines of legacy CSS remain in `index.css` (lines 228–965). Internal-only. |

### Testing

| Area | Status | Notes |
|------|--------|-------|
| Unit tests | Partial | Auth middleware (`auth.middleware.test.js`), rate limiter (`rateLimiter.test.js`), SSRF (`ssrf.test.js`). 3 files. |
| Integration tests | Partial | Auth flows (`auth.test.js`), domain CRUD (`domains.test.js`), health endpoint (`health.test.js`). 3 files. |
| Test setup | Done | `tests/setup.js` — shared fixtures/helpers. |
| Frontend tests | None | No test files exist in `frontend/`. |

---

## What's Missing (Remaining MVP Gaps)

### P0 — Launch Blockers

| Gap | Impact | Effort |
|-----|--------|--------|
| Production deployment | Docker images exist but no hosting is configured. Need a VPS/cloud instance, domain, SSL, and env vars provisioned. | Medium — deploy to a VPS with Docker Compose, or Railway/Render. |

### P1 — First-Month Retention

| Gap | Impact | Effort |
|-----|--------|--------|
| Admin pages Tailwind migration | Internal-only, but looks broken if legacy CSS gets pruned. | Small — 4 pages, same pattern as completed migrations. |

### P2 — Growth & Polish (Post-Launch)

| Gap | Impact | Effort |
|-----|--------|--------|
| Content-based detection (HTML diffing) | Catches subtle defacements that don't change visual appearance. | Medium |
| Alert preferences / escalation rules | Per-domain or per-severity routing. | Medium |
| Slack/Telegram channels | Expand beyond WhatsApp. | Small per channel |
| On-demand report export / CSV download | Enterprise customers expect this. | Small |
| Screenshot storage cleanup / retention policy | Storage costs grow unbounded. | Small |
| Worker health monitoring / heartbeat | Ops visibility. | Small |
| Frontend tests | Quality gate. | Medium |
| DNS/WHOIS monitoring | Domain hijacking detection. | Large |
| Multi-region checks | Reduce false positives. | Large |

---

## Schema

Fresh schema: `db/schema.sql` — Workspace + Memberships RBAC model.

Tables: workspaces, memberships, clients, domains, incident_logs, invoices, invitations, audit_logs.

Migrations: 002 (billing lifecycle), 003 (workspace pivot), 004 (baseline management), 005 (invitations), 006 (notification read tracking).

---

## API Surface Summary

| Route prefix | Endpoints | Auth | Notes |
|-------------|-----------|------|-------|
| `/health` | 1 | None | Health check |
| `/api/auth` | 8 | Mixed | signup, login, logout, me, workspaces, forgot-password, reset-password, update-workspace |
| `/api/billing` | 7 | Mixed | plans (public), current, checkout, webhook (no auth), cancel, reactivate, invoices |
| `/api/clients` | 5 | Auth + workspace | Full CRUD |
| `/api/domains` | 7 | Auth + workspace | CRUD + on-demand check + uptime history |
| `/api/baselines` | 2 | Auth + workspace | View (any member), reset (owner/admin) |
| `/api/incidents` | 2 | Auth + workspace | List + stats |
| `/api/notifications` | 2 | Auth + workspace header | List recent (20) + mark all read |
| `/api/workspaces/:id/invites` | 3 | Auth + owner/admin | Create, list, revoke |
| `/api/invites/accept` | 1 | Auth only | Token-based accept |
| `/api/admin` | 6 | Auth + admin email | Stats, workspaces CRUD, domains, incidents |

**Total: 44 endpoints.**

---

## Summary

The product is launch-ready. Backend is feature-complete (44 endpoints across 10 route files, 0 stubs or TODOs). Every route file, middleware, worker, and alert mechanism has been verified as complete and functional. The core product loop works end-to-end: workspaces sign up → add clients and domains → BullMQ worker monitors on schedule → detects downtime, defacement, and SSL issues → logs incidents → sends WhatsApp alerts + real-time email alerts + weekly PDF reports → in-app notification feed with unread tracking. Multi-tenant isolation via membership-based RLS is solid. Full billing lifecycle with Tap Payments.

**Frontend: 13/17 pages (76%) on Tailwind v4 design system + shared UI component library.** 4 admin pages (`pages/admin/`) are fully functional but use legacy CSS classes and do not import from `components/ui/`. They render correctly because ~740 lines of legacy CSS (lines 228–965 in `index.css`) are preserved. All 13 customer-facing pages use the new design system exclusively.

**Backend tests: 7 files** (3 unit: auth middleware, rate limiter, SSRF; 3 integration: auth flows, domain CRUD, health; 1 setup). No frontend tests exist.

**ESLint is configured** for both backend (`eslint.config.js`, ESLint 9 flat config) and frontend (`frontend/eslint.config.js`). CI lint steps are functional.

**Infrastructure is production-ready**: Docker multi-stage builds for both API and frontend, Docker Compose orchestration (api + worker + nginx), GitHub Actions CI pipeline (lint, test, build, docker), and structured Pino logging.

**The sole P0 blocker to first MRR is production deployment** — provisioning a VPS/cloud instance, domain, SSL, and environment variables.
