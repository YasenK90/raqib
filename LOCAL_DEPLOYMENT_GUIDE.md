# Local Deployment Guide — Defacement Monitor

This guide provides step-by-step instructions for deploying the Defacement Monitor project locally for testing and development.

## Table of Contents

- [Prerequisites](#prerequisites)
- [Option 1: Docker-Based Deployment (Recommended)](#option-1-docker-based-deployment-recommended)
- [Option 2: Development Mode (Direct Execution)](#option-2-development-mode-direct-execution)
- [Environment Configuration](#environment-configuration)
- [Supabase Setup](#supabase-setup)
- [Verification & Testing](#verification--testing)
- [Troubleshooting](#troubleshooting)

---

## Prerequisites

Before you begin, ensure you have the following installed:

- **Node.js** ≥ 20.0.0 ([Download](https://nodejs.org/))
- **npm** (comes with Node.js)
- **Docker** & **Docker Compose** (for Docker-based deployment)
- **Git** (to clone the repository)
- **Supabase Account** (free tier works) — [supabase.com](https://supabase.com)

### Verify Prerequisites

```bash
node --version    # Should be ≥ 20.0.0
npm --version     # Should be ≥ 9.0.0
docker --version  # Should be ≥ 20.10
docker compose version  # Should be ≥ 2.0
```

---

## Option 1: Docker-Based Deployment (Recommended)

This approach uses Docker Compose to run all services (Redis, API, Worker, Frontend, Caddy) in containers, closely mimicking production.

### Step 1: Clone and Navigate to Project

```bash
cd /home/ashenf4ll/Documents/Projects/defacement-monitor
```

### Step 2: Install Dependencies

```bash
# Install backend dependencies
npm install

# Install frontend dependencies
cd frontend && npm install && cd ..
```

### Step 3: Configure Environment Variables

```bash
# Copy the example environment file
cp .env.example .env
```

Edit `.env` and configure the following **required** variables:

```env
# ── Node ──────────────────────────────────────────────────────────────────────
NODE_ENV=development
PORT=3000
LOG_LEVEL=debug

# ── Frontend (CORS whitelist) ─────────────────────────────────────────────────
# For local Docker deployment, use:
FRONTEND_URL=http://localhost
# For Vite dev server (if running frontend separately):
# FRONTEND_DEV_URL=http://localhost:5173

# ── Supabase (REQUIRED - see Supabase Setup section) ──────────────────────────
SUPABASE_URL=https://your-project-ref.supabase.co
SUPABASE_ANON_KEY=your-anon-key
SUPABASE_SERVICE_ROLE_KEY=your-service-role-key

# ── Redis (Docker will handle this) ───────────────────────────────────────────
REDIS_URL=redis://redis:6379

# ── Sessions ──────────────────────────────────────────────────────────────────
# Generate a random 64-character string
SESSION_SECRET=your-random-64-char-secret-here

# ── Admin Access ──────────────────────────────────────────────────────────────
ADMIN_EMAILS=your-email@example.com

# ── Optional: Tap Payments (for billing testing) ──────────────────────────────
TAP_SECRET_KEY=sk_test_placeholder
TAP_PUBLIC_KEY=pk_test_placeholder
TAP_WEBHOOK_SECRET=whsec_placeholder
TAP_CURRENCY=USD
TAP_REDIRECT_URL=http://localhost/billing/success
WEBHOOK_URL=http://localhost:4040/api/billing/webhook

# ── Optional: WhatsApp (for alert testing) ────────────────────────────────────
WHATSAPP_ACCESS_TOKEN=placeholder
WHATSAPP_PHONE_NUMBER_ID=placeholder
WHATSAPP_API_VERSION=v21.0

# ── Optional: Email (for report testing) ──────────────────────────────────────
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_USER=your-email@gmail.com
SMTP_PASS=your-app-password
SMTP_FROM="Dev Monitor <your-email@gmail.com>"

# ── Worker Config ─────────────────────────────────────────────────────────────
MONITOR_CRON=*/5 * * * *
DEFACEMENT_THRESHOLD=40
DOUBLE_TAP_DELAY_MS=30000
SSL_WARNING_DAYS=14
MAX_CONCURRENT_CHECKS=5
SCREENSHOT_DIR=/tmp/monitor-screenshots

# ── PDF Report Config ─────────────────────────────────────────────────────────
REPORT_CRON=0 9 * * 1
```

### Step 4: Build the C++ Native Addon (Optional)

The project includes a C++ perceptual hashing addon. Build it if you want to test defacement detection:

```bash
npm run build:native
```

### Step 5: Start Docker Services

```bash
# Start all services in detached mode
docker compose up -d

# View logs (optional)
docker compose logs -f

# View specific service logs
docker compose logs -f api
docker compose logs -f worker
docker compose logs -f frontend
```

### Step 6: Verify Services are Running

```bash
# Check service status
docker compose ps

# All services should show "healthy" status
# Expected services:
# - sentinel-redis (Redis)
# - sentinel-api (Express API)
# - sentinel-worker (BullMQ Worker)
# - sentinel-frontend (Nginx SPA)
# - sentinel-caddy (Reverse Proxy)
```

### Step 7: Access the Application

- **Frontend**: http://localhost
- **API**: http://localhost/api
- **Health Check**: http://localhost/health

### Step 8: Stop Docker Services

```bash
# Stop all services
docker compose down

# Stop and remove volumes (clean slate)
docker compose down -v
```

---

## Option 2: Development Mode (Direct Execution)

This approach runs services directly on your host machine, ideal for development with hot-reload.

### Step 1: Install Dependencies

```bash
# Install backend dependencies
npm install

# Install frontend dependencies
cd frontend && npm install && cd ..
```

### Step 2: Start Redis (Required)

In hybrid dev mode the API and worker run on your **host** while Redis runs in
Docker, so Redis must be reachable at `127.0.0.1:6379` (the `REDIS_URL` set in
Step 3). The `redis` service in `docker-compose.yml` deliberately publishes no
host port — in full-Docker mode the API and worker share the `sentinel` network
and reach it at `redis://redis:6379`, so exposing it on the host would be
needless attack surface.

To bridge that gap for local dev, create `docker-compose.override.yml` in the
repo root. Compose merges it automatically, and it is gitignored so it can never
reach a deploy:

```yaml
services:
  redis:
    ports:
      - "127.0.0.1:6379:6379"
```

Then start Redis:

```bash
docker compose up -d redis
```

Verify it is reachable from the host:

```bash
docker exec sentinel-redis redis-cli ping   # → PONG  (server is alive)
ss -ltn | grep 6379                         # → 127.0.0.1:6379  (host can reach it)
```

Both checks matter: the first only proves Redis is alive *inside* the container,
the second proves the port is actually published to your host. A container
reported as `healthy` can still be unreachable — its healthcheck runs internally.

> **Bind to `127.0.0.1`, never `0.0.0.0`.** This Redis has no password, so a
> `-p 6379:6379` mapping (the unqualified form) would expose it to your entire
> LAN. Keep the `127.0.0.1:` prefix.

**If you skip this step**, the API and worker log `ECONNREFUSED 127.0.0.1:6379`
on a ~2s retry loop from `src/config/redis.js` and `src/worker/queue.js`, and
`GET /health` reports `"redis":"disconnected"` with HTTP 503.

<details>
<summary>Alternative: install Redis directly on the host</summary>

```bash
# Ubuntu/Debian
sudo apt-get install redis-server
sudo systemctl start redis

# macOS
brew install redis
brew services start redis
```

Set `--maxmemory-policy noeviction` if you tune `maxmemory`; BullMQ requires it,
otherwise Redis can silently evict queued domain-check jobs under memory
pressure. The Docker path above already sets this.

</details>

### Step 3: Configure Environment Variables

```bash
cp .env.example .env
```

Edit `.env` for development mode:

```env
# ── Node ──────────────────────────────────────────────────────────────────────
NODE_ENV=development
PORT=3000
LOG_LEVEL=debug

# ── Frontend ──────────────────────────────────────────────────────────────────
FRONTEND_URL=http://localhost:5173
FRONTEND_DEV_URL=http://localhost:5173

# ── Supabase (REQUIRED) ──────────────────────────────────────────────────────
SUPABASE_URL=https://your-project-ref.supabase.co
SUPABASE_ANON_KEY=your-anon-key
SUPABASE_SERVICE_ROLE_KEY=your-service-role-key

# ── Redis (local) ─────────────────────────────────────────────────────────────
REDIS_URL=redis://127.0.0.1:6379

# ── Sessions ──────────────────────────────────────────────────────────────────
SESSION_SECRET=your-random-64-char-secret-here

# ── Admin Access ──────────────────────────────────────────────────────────────
ADMIN_EMAILS=your-email@example.com

# ... rest of variables same as Docker setup ...
```

### Step 4: Build Native Addon (Optional)

```bash
npm run build:native
```

### Step 5: Start Services (3 Separate Terminals)

**Terminal 1: API Server**
```bash
npm run dev
# Server runs on http://localhost:3000
# Auto-reloads on file changes
```

**Terminal 2: Worker Process**
```bash
npm run worker
# Processes monitoring jobs from Redis queue
```

**Terminal 3: Frontend Dev Server**
```bash
cd frontend && npm run dev
# Runs on http://localhost:5173
# Hot-reload enabled
```

### Step 6: Access the Application

- **Frontend**: http://localhost:5173
- **API**: http://localhost:3000
- **Health Check**: http://localhost:3000/health

---

## Environment Configuration

### Required Variables

| Variable | Description | Example |
|----------|-------------|---------|
| `SUPABASE_URL` | Your Supabase project URL | `https://xyz.supabase.co` |
| `SUPABASE_ANON_KEY` | Supabase anonymous key | `eyJ...` |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase service role key | `eyJ...` |
| `REDIS_URL` | Redis connection string | `redis://127.0.0.1:6379` |
| `SESSION_SECRET` | Random string for sessions | 64-char random string |
| `ADMIN_EMAILS` | Admin user emails | `admin@example.com` |

### Generate SESSION_SECRET

```bash
# Generate a random 64-character string
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

### Optional Variables

These are only needed if you want to test specific features:

- **Tap Payments**: Required for billing/payment testing
- **WhatsApp**: Required for WhatsApp alert testing
- **SMTP**: Required for email report testing

---

## Supabase Setup

### Step 1: Create Supabase Project

1. Go to [supabase.com/dashboard](https://supabase.com/dashboard)
2. Click **New project**
3. Choose organization, name (e.g., `defacement-monitor`), set password, select region
4. Click **Create new project** (wait ~2 minutes)

### Step 2: Deploy Database Schema

The canonical schema is **`supabase/migrations/`**, applied in filename order
(`00000000000001_base_schema.sql` through `00000000000007_alert_suppression.sql`).
See the [README](README.md) § Connecting Supabase for the full list and the
`supabase db push` path.

1. In Supabase dashboard → **SQL Editor**
2. For each migration file, in order: **New query** → paste → **Run**
3. Verify: **Table Editor** should show ten tables: `workspaces`, `memberships`,
   `groups`, `domains`, `incident_logs`, `invoices`, `invitations`, `audit_logs`,
   `profiles`, `maintenance_windows`

> ⚠️ **Do not apply anything under `docs/history/db/`.** Those files predate the
> workspace/groups rename and produce a schema the running code cannot use.

### Step 3: Get API Keys

1. Go to **Project Settings** → **API**
2. Copy:
   - **Project URL** → `SUPABASE_URL`
   - **anon/public key** → `SUPABASE_ANON_KEY`
   - **service_role key** → `SUPABASE_SERVICE_ROLE_KEY` (click "Reveal")

### Step 4: Configure Authentication (Optional)

1. **Authentication** → **Providers**
2. Enable **Email** (default)
3. Optionally enable OAuth providers
4. Under **URL Configuration**:
   - **Site URL**: `http://localhost:5173` (dev) or `http://localhost` (Docker)

---

## Verification & Testing

### 1. Health Check

```bash
# Docker deployment
curl http://localhost/health

# Development mode
curl http://localhost:3000/health
```

Expected response:
```json
{
  "status": "ok",
  "timestamp": "2024-01-01T00:00:00.000Z",
  "services": {
    "database": "connected",
    "redis": "connected"
  }
}
```

### 2. Run Tests

```bash
# Unit tests
npm test

# Integration tests (requires running Supabase)
npm run test:integration
```

### 3. Test Frontend

1. Open browser to frontend URL
2. You should see the login page
3. Try signing up with your admin email
4. Verify you can access the dashboard

### 4. Test API Endpoints

```bash
# Get auth token (after signing up via frontend)
# Then test protected endpoints:

# List domains (requires auth)
curl -H "Authorization: Bearer YOUR_TOKEN" http://localhost:3000/api/domains

# Admin endpoints (requires admin email)
curl -H "Authorization: Bearer YOUR_TOKEN" http://localhost:3000/api/admin/workspaces
```

### 5. Test Worker

```bash
# Check worker logs
docker compose logs -f worker  # Docker
# or check terminal output in dev mode

# Worker should show:
# - Connected to Redis
# - Processing jobs from queue
# - Monitoring domains (if any configured)
```

---

## Troubleshooting

### Issue: Redis Connection Failed

**Symptoms**: `Error: connect ECONNREFUSED 127.0.0.1:6379`, repeating every ~2s
from `component: "redis"` and `Domain check queue error`. `GET /health` returns
HTTP 503 with `"redis":"disconnected"`.

**Most common cause**: Redis is running in Docker but not published to the host,
so nothing is listening on `127.0.0.1:6379`. The container being `healthy` does
**not** mean the host can reach it — the healthcheck runs *inside* the container.

**Diagnose** — work outward from the container:
```bash
docker exec sentinel-redis redis-cli ping   # server alive?      → PONG
ss -ltn | grep 6379                         # host listener?     → 127.0.0.1:6379
docker port sentinel-redis                  # published ports?   → 6379/tcp -> 127.0.0.1:6379
```

If the first succeeds but the second prints nothing, you are missing the port
publish — create `docker-compose.override.yml` per Step 2, then:

```bash
docker compose up -d redis
```

The API and worker reconnect on their own within seconds (`src/config/redis.js`
retries with a capped backoff); no restart needed.

**Other causes**:
```bash
# Redis genuinely not running
docker compose up -d redis
sudo systemctl start redis   # if installed on the host instead

# REDIS_URL points somewhere else — in hybrid dev it must be the host loopback,
# not the in-network name (redis://redis:6379 only works from inside Compose)
grep REDIS_URL .env          # → redis://127.0.0.1:6379
```

**Health check hangs with no response at all** (curl times out, zero bytes):
that is usually *not* Redis. Check whether the API process is suspended rather
than running — `ps -o pid,stat,args -p <pid>` showing state `T` means it was
stopped by job control (a stray Ctrl+Z). Resume it with `kill -CONT <pid>`.

### Issue: Supabase Connection Failed

**Symptoms**: `Error: Invalid API key` or `Connection refused`

**Solution**:
1. Verify `.env` has correct Supabase credentials
2. Check Supabase project is active (not paused)
3. Verify database schema was deployed correctly

### Issue: Port Already in Use

**Symptoms**: `Error: listen EADDRINUSE :::3000`

**Solution**:
```bash
# Find process using port 3000
lsof -i :3000
# Kill the process
kill -9 <PID>
```

### Issue: Docker Services Not Starting

**Symptoms**: Services show "unhealthy" status

**Solution**:
```bash
# Check logs for specific service
docker compose logs api
docker compose logs worker
docker compose logs frontend

# Restart services
docker compose restart

# Rebuild if needed
docker compose up -d --build
```

### Issue: Frontend Build Fails

**Symptoms**: `npm run build` fails in frontend/

**Solution**:
```bash
cd frontend
rm -rf node_modules package-lock.json
npm install
npm run build
```

### Issue: Native Addon Build Fails

**Symptoms**: `npm run build:native` fails

**Solution**:
```bash
# Install build tools
# Ubuntu/Debian
sudo apt-get install build-essential python3

# macOS
xcode-select --install

# Then rebuild
npm run build:native
```

### Issue: CORS Errors

**Symptoms**: `Access-Control-Allow-Origin` errors in browser

**Solution**:
1. Check `FRONTEND_URL` in `.env` matches your actual frontend URL
2. For Docker: `FRONTEND_URL=http://localhost`
3. For dev mode: `FRONTEND_URL=http://localhost:5173`
4. Restart API server after changing `.env`

---

## Quick Reference

### Docker Commands

```bash
# Start all services
docker compose up -d

# Stop all services
docker compose down

# View logs
docker compose logs -f

# Restart specific service
docker compose restart api

# Rebuild and start
docker compose up -d --build

# Clean restart (remove volumes)
docker compose down -v && docker compose up -d
```

### Development Commands

```bash
# Start API (with auto-reload)
npm run dev

# Start Worker
npm run worker

# Start Frontend
cd frontend && npm run dev

# Run tests
npm test
npm run test:integration

# Lint code
npm run lint
```

### Useful URLs

| Service | Docker URL | Dev Mode URL |
|---------|------------|--------------|
| Frontend | http://localhost | http://localhost:5173 |
| API | http://localhost/api | http://localhost:3000 |
| Health | http://localhost/health | http://localhost:3000/health |

---

## Next Steps

After successful local deployment:

1. **Create your first workspace**: Sign up via the frontend
2. **Add domains**: Use the dashboard to add domains for monitoring
3. **Test monitoring**: Worker will automatically check domains based on `MONITOR_CRON`
4. **Configure alerts**: Set up WhatsApp/Email in `.env` for incident notifications
5. **Review logs**: Check `docker compose logs` or terminal output for debugging

For more information, see:
- [`README.md`](README.md) — Project overview
- [`THREAT_MODEL.md`](THREAT_MODEL.md) — Security considerations
- [`docs/ROADMAP.md`](docs/ROADMAP.md) — Planned features
