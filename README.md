<p align="center">
  <img src="frontend/public/raqib-mark.svg" alt="Raqib" width="96" height="96" />
</p>

# Raqib — Defacement & Uptime Monitor

> **Raqib** (رقيب) means *the watcher*. It is a white-labeled B2B micro-SaaS platform for
> defacement detection, uptime monitoring, and SSL certificate tracking — built for MENA
> web agencies.

<p>
  <img alt="Node.js ≥ 22" src="https://img.shields.io/badge/Node.js-%E2%89%A522-339933?logo=node.js&logoColor=white" />
  <img alt="React 19" src="https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black" />
  <img alt="Supabase" src="https://img.shields.io/badge/Supabase-Postgres%20%2B%20Auth%20%2B%20RLS-3ECF8E?logo=supabase&logoColor=white" />
  <img alt="License: UNLICENSED" src="https://img.shields.io/badge/license-UNLICENSED-lightgrey" />
</p>

Multi-tenant workspaces with role-based access, a BullMQ monitoring worker, WhatsApp/email/PDF
alerting, Tap Payments billing, and a React SPA in English and Arabic.

Defacement detection uses two independent signals from a single page load. A perceptual
hash of the screenshot catches wholesale visual replacement; a fingerprint of the
post-JavaScript DOM catches what it structurally cannot — a single injected line of text,
and injections that are invisible by design, like a hidden iframe, an off-screen SEO link
block, or a miner script, where the page still looks perfect. Content comparison emits
named signals which a separate policy layer scores, so text drift can corroborate a
structural finding but never raise an alert on its own.

Incidents have explicit lifecycle state — one open incident per (domain, type), enforced
by a database index — and alerting runs through a single dispatcher with maintenance
windows, quiet hours, severity thresholds and per-domain overrides.

For a full feature inventory and the current gap list, see [CURRENT_STATE.md](CURRENT_STATE.md).

## Contents

- [Public API](#public-api)
- [Tech Stack](#tech-stack)
- [Quick Start](#quick-start)
- [Connecting Supabase](#connecting-supabase)
- [Project Structure](#project-structure)
- [Scripts](#scripts)
- [Testing](#testing)
- [Detection and alerting](#detection-and-alerting)
- [Internationalization](#internationalization)
- [Deployment](#deployment)
- [Roadmap](#roadmap)
- [License](#license)

## Public API

The monitoring data is available read-only via workspace API keys
(`Authorization: Bearer sk_live_…`) at `/api/v1/*` — domains with 30-day
uptime and integrity scores, incident history, and the OpenAPI spec at
`/api/v1/openapi.json`. Outbound alert webhooks are HMAC-signed
(`X-Raqib-Signature`). See [docs/API.md](docs/API.md) for the full
reference; the security posture lives in [THREAT_MODEL.md](THREAT_MODEL.md).

## Tech Stack

- **Runtime**: Node.js ≥ 22
- **API**: Express 4
- **Database / Auth**: Supabase (PostgreSQL + Auth + RLS + Storage)
- **Queue / Cache**: Redis (BullMQ, ioredis)
- **Billing**: Tap Payments
- **Alerts**: WhatsApp Business API, Nodemailer (SMTP), PDFKit weekly reports
- **Screenshots**: Puppeteer
- **Perceptual hashing**: C++ addon via node-addon-api (JS fallback in dev)
- **Content fingerprinting**: in-page DOM extraction — no HTML-parser dependency, and computed style plus geometry are only available on a live page
- **Frontend**: Vite + React 19, React Router 7, Tailwind CSS v4, shadcn/Radix, Recharts
- **Tests**: Jest + Supertest (backend), Vitest + Testing Library (frontend)

## Quick Start

```bash
# 1. Install dependencies
npm install
cd frontend && npm install && cd ..

# 2. Copy and fill in your environment variables
cp .env.example .env

# 3. Apply the database schema (see "Connecting Supabase" below)

# 4. Start Redis
docker compose up -d redis

# 5. Start the API (terminal 1)
npm run dev

# 6. Start the monitoring worker (terminal 2)
npm run worker

# 7. Start the frontend (terminal 3)
cd frontend && npm run dev
```

For the full containerized path (redis + api + worker + frontend + Caddy), see
[LOCAL_DEPLOYMENT_GUIDE.md](LOCAL_DEPLOYMENT_GUIDE.md).

---

## Connecting Supabase

### Step 1 — Create a Supabase project

1. Go to [supabase.com/dashboard](https://supabase.com/dashboard) and sign in.
2. Click **New project**, pick an organization, name it (e.g. `raqib`), set a strong database password, and choose a region close to your users (for MENA: a European or Middle-Eastern region).
3. Wait for provisioning (~2 minutes).

### Step 2 — Apply the schema

The canonical schema lives in **`supabase/migrations/`** and is applied in filename order:

| File | Contents |
|---|---|
| `00000000000001_base_schema.sql` | Tables, indexes, RLS policies, functions, triggers |
| `00000000000002_notification_read_tracking.sql` | `memberships.notification_read_at` |
| `00000000000003_grants.sql` | Role grants |
| `00000000000004_fix_rls_recursion.sql` | RLS policy corrections |
| `00000000000005_incident_lifecycle.sql` | Incident status/resolution, the one-open-incident index, path-based screenshot columns |
| `00000000000006_content_baseline.sql` | `domains.baseline_content` — the DOM fingerprint |
| `00000000000007_alert_suppression.sql` | `maintenance_windows`, `alert_prefs`, notification outcome columns |

Either link the project and push with the Supabase CLI (installed as a devDependency —
invoke the local binary directly; `npx supabase` does not resolve here):

```bash
./node_modules/.bin/supabase link --project-ref <your-project-ref>
./node_modules/.bin/supabase db push
```

…or paste each file, in order, into the dashboard **SQL Editor** and run it.

> ⚠️ **Do not apply anything under `docs/history/db/`.** Those files are kept for
> history only and describe the pre-rename schema (`clients` instead of `groups`, no
> `profiles` table). The running code will not work against them. They used to live at
> `db/`, which read like the place to start — a single `psql -f db/schema.sql` produced a
> broken database with nothing to suggest why.

After applying, the **Table Editor** should show ten tables: `workspaces`,
`memberships`, `groups`, `domains`, `incident_logs`, `invoices`, `invitations`,
`audit_logs`, `profiles`, `maintenance_windows`.

### Step 3 — Create the storage buckets

Run the script rather than clicking through the dashboard:

```bash
npm run setup:storage
```

It creates `baselines` (reference screenshots per domain) and `incidents` (screenshots
attached to incidents) as **private** buckets, 5 MB, `image/png` and `image/jpeg`. It is
idempotent, and exits non-zero if either bucket is missing afterwards, so it can gate a
deploy.

This used to be a manual step, and skipping it produced no error anywhere — the code
uploaded to a bucket nothing had created and every failure was swallowed, so screenshots
simply never persisted. Use the script.

### Step 4 — Get your API keys

**Project Settings → API**:

| Setting | `.env` variable |
|---|---|
| Project URL | `SUPABASE_URL` |
| `anon` / public key | `SUPABASE_ANON_KEY` |
| `service_role` key | `SUPABASE_SERVICE_ROLE_KEY` |

> ⚠️ The `service_role` key bypasses Row Level Security. Never expose it client-side —
> it is used only by the API and the worker.

### Step 5 — Configure `.env`

```env
SUPABASE_URL=https://your-project-ref.supabase.co
SUPABASE_ANON_KEY=eyJ...
SUPABASE_SERVICE_ROLE_KEY=eyJ...
```

See `.env.example` for the complete list (Redis, Tap Payments, SMTP, WhatsApp, `ADMIN_EMAILS`, `MONITOR_CRON`).

### Step 6 — Enable authentication

1. **Authentication → Providers**: Email is enabled by default; optionally enable Google.
2. **URL Configuration**: set **Site URL** to your frontend origin (e.g. `https://app.yourdomain.com`).

A database trigger (`on_auth_user_created`) auto-provisions a workspace and an owner
membership on first signup — no extra wiring needed.

### Step 7 — Verify

```bash
npm run dev
curl http://localhost:3000/health
```

### Admin access

`/admin` and `/api/admin/*` are restricted to users whose email appears in
`ADMIN_EMAILS` (comma-separated), e.g. `ADMIN_EMAILS=admin@yourdomain.com`.

---

## Project Structure

```
raqib/
├── server.js                # Express API entry point
├── docker-compose.yml       # redis, api, worker, frontend, caddy
├── Dockerfile / Caddyfile
├── supabase/migrations/     # Canonical database schema
├── src/
│   ├── config/              # Supabase client, Redis, logger, plans, session
│   ├── middleware/          # auth, adminAuth, security, rateLimiter, contentLanguage
│   ├── routes/              # auth, billing, groups, domains, baselines, incidents,
│   │                        # maintenance, notifications, invites, admin, health
│   ├── worker/              # queue, scheduler, processor, puppeteer, ssrf,
│   │                        # content (DOM fingerprint), contentPolicy (scoring),
│   │                        # incidents (lifecycle), baseline (approveCurrentState),
│   │                        # heartbeat, billingCron
│   ├── alerts/              # dispatch (the only send path), notificationPolicy,
│   │                        # prefsValidation, whatsapp, incidentEmail, pdfReport
│   ├── storage/             # screenshots — bucket names, paths, read-time signing
│   ├── i18n/                # Backend t() + en/ar catalogs
│   └── native/              # C++ perceptual-hash addon
├── scripts/                 # seed, ensureBuckets, verifyIncidentLifecycle.sql
├── tests/                   # unit, integration, security (Jest + Supertest)
├── frontend/
│   └── src/
│       ├── pages/           # 15 app pages + 4 admin + landing
│       ├── components/ui/   # Dossier design system (31 components)
│       ├── components/incidents/  # SignalList, IncidentEvidence, IncidentTimeline
│       ├── components/settings/   # AlertPreferences
│       ├── contexts/        # AuthContext, LocaleContext
│       ├── i18n/catalogs/   # en / ar
│       └── test/            # Vitest suites (i18n, bidi, typography, policy)
└── docs/
    ├── ROADMAP.md
    ├── DEPLOYMENT.md         # Production runbook
    └── history/db/           # Pre-rename schema — do not apply
```

## Scripts

### Backend

| Command | Description |
|---|---|
| `npm run dev` | API server with `--watch` auto-reload |
| `npm start` | API server (production) |
| `npm run worker` | BullMQ monitoring worker |
| `npm run setup:storage` | Provision the `baselines` / `incidents` buckets (idempotent) |
| `npm run seed` | Populate a local database with demo workspaces and domains |
| `npm run build:native` | Compile the C++ hashing addon |
| `npm run lint` | ESLint |
| `npm test` | Full Jest suite |
| `npm run test:unit` / `test:integration` | Scoped Jest runs |

### Frontend (`cd frontend`)

| Command | Description |
|---|---|
| `npm run dev` | Vite dev server |
| `npm run build` | Production build |
| `npm run preview` | Serve the production build |
| `npm run lint` | ESLint |
| `npm test` | Vitest (single run) |
| `npm run test:watch` | Vitest watch mode |

## Testing

Redis and Supabase are mocked, so no live services are required.

- **Backend** — `npm test` runs **58 Jest suites / 563 tests** across the unit,
  integration, and security layers.
- **Frontend** — `cd frontend && npm test` runs **133 Vitest tests** covering locale
  context, catalog parity, bidi/RTL behaviour, font loading, typography policy, the
  notification bell, the skip-to-content link, incident evidence rendering, the maintenance
  form, and a hardcoded-string guard that fails the build if user-visible copy bypasses
  `t()`. A separate CI pass (`npm run verify:csp`) loads the built app in headless Chromium
  under the production CSP.

Two things the Jest suite deliberately does not cover, because it mocks Supabase and has
no real-database harness:

- **Schema invariants** — the CHECK constraints and the partial unique index behind the
  incident lifecycle are asserted by `scripts/verifyIncidentLifecycle.sql`, which runs ten
  checks inside a rolled-back transaction and is safe against a database with real data:

  ```bash
  docker cp scripts/verifyIncidentLifecycle.sql supabase_db_<project>:/tmp/v.sql
  docker exec -i supabase_db_<project> psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f /tmp/v.sql
  ```

- **The migration chain from empty** — `./node_modules/.bin/supabase db reset` replays all
  seven migrations against a fresh database, which is the path a real deployment takes.
  Re-run `npm run setup:storage` and `npm run seed` afterwards.

## Detection and alerting

Both detectors run from one page load — the previous arrangement loaded every monitored
page a second time to read its markup, for a signal nothing consumed.

**Content signals.** Comparison against the stored DOM fingerprint emits named codes
(`hidden_link_block`, `redirect_target_changed`, `form_action_changed`, `iframe_injected`,
`script_host_added`, `text_similarity_drop`, and ten more), recorded on the incident and
rendered in the UI so an operator is told *what* changed rather than just that something
did. `src/worker/contentPolicy.js` scores them by confidence: a structural finding stands
alone, while text and DOM drift are capped below high confidence and can never alert by
themselves — a news homepage legitimately rewrites itself hourly. A verdict resting only on
weak signals triggers a second capture and keeps just the signals that persisted, which is
how carousels and ad rotations are removed from the picture. A built-in trusted-host list
plus `CONTENT_TRUSTED_HOSTS` stops routine analytics from reading as compromise.

**Incident lifecycle.** One open incident per (domain, type), enforced by a partial unique
index rather than an application check, because an on-demand check can race a scheduled
one. Repeat detections bump a counter instead of inserting a row, and only the first one
alerts. Downtime and SSL incidents auto-resolve when the condition clears; defacement is
settled by a person, because a defaced page keeps failing the hash comparison until
somebody resets the baseline — so a passing check could only ever trail the human action.
Accepting a change moves the screenshot hash and the content fingerprint together, from one
capture, or the next check would re-flag what was just accepted.

**Alerting.** Every alert leaves through `src/alerts/dispatch.js`. Maintenance windows
(one-off, daily or weekly, timezone-aware, workspace-wide or per-domain) outrank everything
including a critical alert — during a planned change, that alert is what the window exists
to prevent. Quiet hours are the weaker statement and can be overridden for critical.
Recovery notifications are never suppressed by severity or quiet hours: withholding "it is
fixed" leaves an operator believing a site is still down.

Suppression stops the *notification*, never the *incident*. The record is always written,
with the reason it stayed quiet, because an unrecorded outage silently becomes uptime.

## Internationalization

The frontend is fully bilingual (English / Arabic) with `dir`/`lang` switching, logical
CSS properties, mirrored directional icons, IBM Plex Sans Arabic for the Arabic register,
and machine-readable data (URLs, timestamps, hashes) pinned LTR. The marketing landing
page is deliberately English-only.

The backend is localized too, from two different sources on purpose:

- **API responses** follow the caller's own UI language (`profiles.locale`). Every
  response carries a stable machine-readable `error` code plus a localized `message`;
  clients branch on the code, users read the message.
- **Alerts** follow the workspace's notification language (`workspaces.locale`), not the
  locale of whoever triggered the check — a shared inbox and a single WhatsApp number
  each have exactly one language. Incident emails render RTL with bidi isolation on URLs
  and timestamps, so a hostname can never be visually reordered.

Two deliberate exceptions: the Tap webhook replies in English (it is read by Tap, not a
person, and has no authenticated caller), and the weekly PDF report is English because
PDFKit silently drops Arabic — correct output would need an embedded TTF plus glyph
shaping plus bidi reordering. The reasoning is recorded in `src/alerts/pdfReport.js`.

Language is set per user in **Settings** (UI language) and per workspace (notification
language).

## Deployment

`docker compose up -d` builds and runs five services: `redis`, `api` (Express + billing
and report crons), `worker` (BullMQ processor), `frontend` (Nginx-served SPA), and
`caddy` (reverse proxy). GitHub Actions (`.github/workflows/ci.yml`) lints, tests and
smoke-boots the backend, lints, tests and builds the frontend, and verifies both Docker
images build.

**For production, follow [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)** — a step-by-step
runbook covering host provisioning, the Supabase checklist, TLS setup, every environment
variable, and an end-to-end verification of the payment → monitoring → alert path against
real services.

> ⚠️ Three prerequisites are easy to miss.
>
> **Rotate the Supabase `service_role` key.** `.env.example` is scrubbed to placeholders
> now, but a real signed key was committed to it and **git history still holds the value**.
> That key bypasses Row Level Security entirely, so rotation — not history rewriting — is
> the fix. Step 0 of the runbook.
>
> **Fix TLS.** The shipped `Caddyfile` uses a hostname-less `:80` block with only port 80
> mapped, so Caddy serves plain HTTP and never requests a certificate until you name your
> domain and map 443. Step 3.
>
> **Run `npm run setup:storage`.** Without the buckets, screenshot capture fails and
> incidents arrive with no evidence. The script exits non-zero when a bucket is missing, so
> it can gate the deploy. Step 2.4.

Local Docker walkthrough: [LOCAL_DEPLOYMENT_GUIDE.md](LOCAL_DEPLOYMENT_GUIDE.md).
Security posture: [THREAT_MODEL.md](THREAT_MODEL.md).

## Roadmap

Planned features are listed in [docs/ROADMAP.md](docs/ROADMAP.md); near-term gaps and
their priorities are in [CURRENT_STATE.md](CURRENT_STATE.md).

## License

UNLICENSED — private and proprietary.
