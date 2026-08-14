# Sentinel — Defacement & Uptime Monitor

White-labeled B2B micro-SaaS platform for defacement detection, uptime monitoring, and SSL certificate tracking — built for MENA web agencies.

Multi-tenant workspaces with role-based access, a BullMQ monitoring worker (screenshot + perceptual-hash defacement detection, HTTP uptime, TLS expiry), WhatsApp/email/PDF alerting, Tap Payments billing, and a React SPA in English and Arabic.

For a full feature inventory and the current gap list, see [CURRENT_STATE.md](CURRENT_STATE.md).

## Tech Stack

- **Runtime**: Node.js ≥ 20
- **API**: Express 4
- **Database / Auth**: Supabase (PostgreSQL + Auth + RLS + Storage)
- **Queue / Cache**: Redis (BullMQ, ioredis)
- **Billing**: Tap Payments
- **Alerts**: WhatsApp Business API, Nodemailer (SMTP), PDFKit weekly reports
- **Screenshots**: Puppeteer
- **Perceptual hashing**: C++ addon via node-addon-api (JS fallback in dev)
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
2. Click **New project**, pick an organization, name it (e.g. `defacement-monitor`), set a strong database password, and choose a region close to your users (for MENA: a European or Middle-Eastern region).
3. Wait for provisioning (~2 minutes).

### Step 2 — Apply the schema

The canonical schema lives in **`supabase/migrations/`** and is applied in filename order:

| File | Contents |
|---|---|
| `00000000000001_base_schema.sql` | Tables, indexes, RLS policies, functions, triggers |
| `00000000000002_notification_read_tracking.sql` | `memberships.notification_read_at` |
| `00000000000003_grants.sql` | Role grants |
| `00000000000004_fix_rls_recursion.sql` | RLS policy corrections |

Either link the project and push with the Supabase CLI (installed as a devDependency —
invoke the local binary directly; `npx supabase` does not resolve here):

```bash
./node_modules/.bin/supabase link --project-ref <your-project-ref>
./node_modules/.bin/supabase db push
```

…or paste each file, in order, into the dashboard **SQL Editor** and run it.

> ⚠️ **Do not apply `db/schema.sql` or `db/migrations/`.** Those files are kept for
> history only and describe the pre-rename schema (`clients` instead of `groups`, no
> `profiles` table). The running code will not work against them.

After applying, the **Table Editor** should show nine tables: `workspaces`,
`memberships`, `groups`, `domains`, `incident_logs`, `invoices`, `invitations`,
`audit_logs`, `profiles`.

### Step 3 — Create the storage buckets

In **Storage**, create two **private** buckets, 5 MB limit, allowing `image/png` and `image/jpeg`:

- `baselines` — reference screenshots per domain
- `incidents` — screenshots attached to incidents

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
defacement-monitor/
├── server.js                # Express API entry point
├── docker-compose.yml       # redis, api, worker, frontend, caddy
├── Dockerfile / Caddyfile
├── supabase/migrations/     # Canonical database schema
├── db/                      # Historical schema — do not apply
├── src/
│   ├── config/              # Supabase client, Redis, logger, plans, session
│   ├── middleware/          # auth, adminAuth, security, rateLimiter, contentLanguage
│   ├── routes/              # auth, billing, groups, domains, baselines,
│   │                        # incidents, notifications, invites, admin, health
│   ├── worker/              # BullMQ queue, scheduler, processor, puppeteer,
│   │                        # ssrf, billingCron, legacy monitor
│   ├── alerts/              # whatsapp, incidentEmail, pdfReport
│   ├── i18n/                # Backend t() + en/ar catalogs
│   └── native/              # C++ perceptual-hash addon
├── tests/                   # unit, integration, security (Jest + Supertest)
├── frontend/
│   └── src/
│       ├── pages/           # 14 app pages + 4 admin + landing/
│       ├── components/ui/   # Dossier design system (31 components)
│       ├── contexts/        # AuthContext, LocaleContext
│       ├── i18n/catalogs/   # en / ar
│       └── test/            # Vitest suites (i18n, bidi, typography, policy)
└── docs/ROADMAP.md
```

## Scripts

### Backend

| Command | Description |
|---|---|
| `npm run dev` | API server with `--watch` auto-reload |
| `npm start` | API server (production) |
| `npm run worker` | BullMQ monitoring worker |
| `npm run worker:legacy` | Single-process cron loop (superseded) |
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

Backend: `npm test` runs 15 suites (unit, integration, security) — **167 tests, all
passing**. Redis and Supabase are mocked, so no live services are required.

Frontend: `cd frontend && npm test` runs 12 Vitest suites (**45 tests, all passing**) —
locale context, catalog parity, bidi/RTL behaviour, font loading, typography policy, the
notification bell, the skip-to-content link, and a hardcoded-string guard that fails the
build if user-visible copy bypasses `t()`.

If a Jest run hangs past ~180s on open handles from the Redis or Supabase config
imports, use `npx jest --coverage=false --forceExit`.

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

> ⚠️ Two prerequisites are easy to miss. `.env.example` currently contains a **real
> Supabase `service_role` key** that must be rotated (it bypasses RLS). And the shipped
> `Caddyfile` uses a hostname-less `:80` block with only port 80 mapped, so Caddy serves
> plain HTTP and never requests a certificate until you name your domain and map 443.
> These are Step 0 and Step 3 of the runbook.

Local Docker walkthrough: [LOCAL_DEPLOYMENT_GUIDE.md](LOCAL_DEPLOYMENT_GUIDE.md).
Security posture: [THREAT_MODEL.md](THREAT_MODEL.md).

## Roadmap

Planned features are listed in [docs/ROADMAP.md](docs/ROADMAP.md); near-term gaps and
their priorities are in [CURRENT_STATE.md](CURRENT_STATE.md).

## License

UNLICENSED — private and proprietary.
