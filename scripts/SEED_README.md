# Local Dev Seed — Quick Reference

## Prerequisites

- Docker running
- Node ≥ 20

## 1. Install & start the local Supabase stack

```bash
# First time only
npm install          # installs supabase CLI as devDep

./node_modules/.bin/supabase start   # pulls images + starts Postgres/Auth/Studio (~2 min first run)
```

> **Note:** use `./node_modules/.bin/supabase` — the plain `npx supabase` form
> fails in some environments (the sandboxed CLI can't reach the Docker socket
> through npx). On a machine where `npx supabase` works, it's equivalent.
>
> If start reports *"supabase start is already running"* but the DB container is
> exited, run `./node_modules/.bin/supabase stop` first to clear the stale state,
> then start again. First attempt may roll back if the `realtime` container is
> slow to pass its healthcheck — rerun the same command; the second attempt
> usually succeeds.

Ports after start:

| Service | URL |
|---|---|
| API gateway | http://127.0.0.1:54321 |
| Postgres | postgresql://postgres:postgres@127.0.0.1:54322/postgres |
| Studio | http://127.0.0.1:54323 |

The `.env` and `frontend/.env.local` are already wired to the local stack with the
well-known CLI dev keys. No manual key copy needed.

## 2. Start Redis (required for the API)

The API and worker run on your host and expect Redis at `127.0.0.1:6379`, but
`docker-compose.yml` deliberately publishes no host port (in full-Docker mode
services reach it in-network at `redis://redis:6379`). Create a gitignored
`docker-compose.override.yml` in the repo root to bridge the gap:

```yaml
services:
  redis:
    ports:
      - "127.0.0.1:6379:6379"
```

```bash
docker compose up -d redis
docker exec sentinel-redis redis-cli ping   # → PONG  (server alive)
ss -ltn | grep 6379                         # → 127.0.0.1:6379  (reachable from host)
```

> Keep the `127.0.0.1:` prefix — a bare `-p 6379:6379` binds `0.0.0.0` and
> exposes an unauthenticated Redis to your whole LAN.

Without this the API logs `ECONNREFUSED 127.0.0.1:6379` on a ~2s retry loop and
`/health` reports `"redis":"disconnected"`. See `LOCAL_DEPLOYMENT_GUIDE.md`
Step 2 for the full explanation.

## 3. Seed dummy data

```bash
npm run seed
```

Re-running is safe — it deletes and recreates the seed users each time.

## 4. Seeded accounts

All passwords: **`password123`**

| Email | Role | Workspace | Plan |
|---|---|---|---|
| `apimaster90@gmail.com` | **admin** + owner | Sentinel HQ | Starter (trialing) |
| `owner@acme.test` | owner | Acme Web Studio | Professional (active) |
| `owner@nova.test` | owner | Nova Digital | Enterprise (past_due) |
| `member@acme.test` | member | Acme Web Studio | — |

## 5. Start the app

```bash
# Terminal 1 — backend
npm run dev

# Terminal 2 — frontend
cd frontend && npm run dev
# → http://localhost:5173
```

## 6. Reset to clean state

```bash
./node_modules/.bin/supabase db reset   # re-applies all migrations
npm run seed                            # re-seeds
```

## 7. Switch back to hosted Supabase

In `.env`, comment the LOCAL lines and uncomment the three HOSTED lines.
In `frontend/.env.local`, update `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`
to the hosted project values.
