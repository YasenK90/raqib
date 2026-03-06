# Defacement & Uptime Monitor

White-labeled B2B micro-SaaS platform for defacement detection, uptime monitoring, and SSL certificate tracking — built for MENA web agencies.

## Tech Stack

- **Runtime**: Node.js ≥ 20
- **Framework**: Express 4
- **Database**: Supabase (PostgreSQL + Auth + RLS)
- **Cache**: Redis (ioredis)
- **Billing**: Tap Payments
- **Alerts**: WhatsApp Business API, Email (Nodemailer), PDF Reports (PDFKit)
- **Screenshots**: Puppeteer
- **Native Hashing**: C++ addon via node-addon-api

## Quick Start

```bash
# 1. Install dependencies
npm install
cd frontend && npm install && cd ..

# 2. Copy and fill in your environment variables
cp .env.example .env

# 3. Start services with Docker Compose (Postgres, Redis)
docker compose up -d

# 4. Set up Supabase (see below)

# 5. Start the development server
npm run dev

# 6. Start the monitoring worker (separate terminal)
npm run worker

# 7. Start the frontend development server (separate terminal)
cd frontend && npm run dev
```

---

## Connecting Supabase

### Step 1 — Create a Supabase Project

1. Go to [supabase.com/dashboard](https://supabase.com/dashboard) and sign in (or create an account).
2. Click **New project**.
3. Choose your **Organization**, give the project a name (e.g. `defacement-monitor`), set a strong **database password** (save it somewhere secure), and select a **region** close to your users (for MENA, choose a European or Middle-Eastern region).
4. Click **Create new project** and wait for provisioning (~2 minutes).

### Step 2 — Deploy the Database Schema

1. In the Supabase dashboard, go to the **SQL Editor** (left sidebar).
2. Click **New query**.
3. Open the file `db/schema.sql` from this project, copy its entire content, and paste it into the SQL editor.
4. Click **Run** (or press Ctrl/Cmd + Enter).
5. You should see `Success. No rows returned.` — this means all tables, indexes, RLS policies, and triggers have been created.

> **Tip:** You can verify the tables were created by going to **Table Editor** in the sidebar — you should see: `agencies`, `clients`, `domains`, `incident_logs`, and `audit_logs`.

### Step 3 — Get Your API Keys

1. Go to **Project Settings** → **API** (under "Configuration" in the sidebar).
2. Copy these three values:

| Setting | `.env` Variable | Where to Find |
|---|---|---|
| **Project URL** | `SUPABASE_URL` | Under "Project URL" |
| **anon / public** key | `SUPABASE_ANON_KEY` | Under "Project API keys" |
| **service_role** key | `SUPABASE_SERVICE_ROLE_KEY` | Under "Project API keys" (click "Reveal") |

> ⚠️ **Security**: The `service_role` key bypasses Row Level Security. **Never** expose it on the client side. It should only be used server-side (in the worker and API routes).

### Step 4 — Configure Your `.env`

Open your `.env` file and fill in the Supabase values:

```env
SUPABASE_URL=https://your-project-ref.supabase.co
SUPABASE_ANON_KEY=eyJ...your-anon-key
SUPABASE_SERVICE_ROLE_KEY=eyJ...your-service-role-key
```

### Step 5 — Enable Authentication (Optional but Recommended)

1. In Supabase dashboard → **Authentication** → **Providers**.
2. Enable **Email** sign-in (already enabled by default).
3. Optionally enable **Google**, **GitHub**, or other OAuth providers for your agency users.
4. Under **URL Configuration**, set **Site URL** to your frontend URL (e.g. `https://app.yourdomain.com`).

### Step 6 — Verify the Connection

Start the server and hit the health endpoint:

```bash
npm run dev
# In another terminal:
curl http://localhost:3000/health
```

If the server starts without Supabase errors, you're connected.

### Admin access

Admin routes (`/admin`, `/api/admin/*`) are available only to users whose email is listed in `ADMIN_EMAILS` (comma-separated) in `.env`. Set it to your platform admin email(s), e.g. `ADMIN_EMAILS=admin@yourdomain.com`.

---

## Project Structure

```
defacement-monitor/
├── server.js              # Express API entry point
├── package.json
├── .env.example           # Template for environment variables
├── .gitignore
├── db/
│   └── schema.sql         # Supabase PostgreSQL schema (RLS + triggers)
├── scripts/
│   └── ngrok.sh           # Ngrok tunnel helper for webhook testing
└── src/
    ├── config/            # Supabase client, Redis, session config
    ├── middleware/         # Auth, security headers, rate limiting
    ├── routes/            # API routes (billing, domains, health)
    ├── worker/            # Background monitoring worker
    ├── alerts/            # WhatsApp, email, PDF report generators
    └── native/            # C++ perceptual hashing addon
```

## Scripts

| Command | Description |
|---|---|
| `npm run dev` | Start API server with auto-reload |
| `npm start` | Start API server (production) |
| `npm run worker` | Start the background monitoring worker |
| `npm run build:native` | Compile the C++ hashing addon |
| `npm run lint` | Run ESLint |
| `npm test` | Run Jest unit tests |
| `npm run test:integration` | Run Jest integration tests |

## Testing

1. **Unit tests**: `npm test` runs isolated unit tests for the auth middleware, SSRF validator, and rate limiters.
2. **Integration tests**: `npm run test:integration` tests the API endpoints (health, auth, domains) using Supertest.

## Frontend
The dashboard is a Vite + React SPA located in `frontend/`.
- Development: `cd frontend && npm run dev`
- Build for production: `cd frontend && npm run build`

## Roadmap

Planned features (monitoring, billing, admin, reporting, security) are listed in [docs/ROADMAP.md](docs/ROADMAP.md).

## License

UNLICENSED — Private & proprietary.
