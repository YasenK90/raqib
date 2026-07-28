# Local Dev Seed — Quick Reference

## Prerequisites

- Docker running
- Node ≥ 20

## 1. Install & start the local Supabase stack

```bash
# First time only
npm install          # installs supabase CLI as devDep

npx supabase start   # pulls images + starts Postgres/Auth/Studio (~2 min first run)
```

Ports after start:

| Service | URL |
|---|---|
| API gateway | http://127.0.0.1:54321 |
| Postgres | postgresql://postgres:postgres@127.0.0.1:54322/postgres |
| Studio | http://127.0.0.1:54323 |

The `.env` and `frontend/.env.local` are already wired to the local stack with the
well-known CLI dev keys. No manual key copy needed.

## 2. Start Redis (required for the API)

```bash
docker run -d --name redis -p 6379:6379 redis:7-alpine
# or if already created: docker start redis
```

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
npx supabase db reset   # re-applies all migrations
npm run seed            # re-seeds
```

## 7. Switch back to hosted Supabase

In `.env`, comment the LOCAL lines and uncomment the three HOSTED lines.
In `frontend/.env.local`, update `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`
to the hosted project values.
