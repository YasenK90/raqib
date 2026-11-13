# Production Deployment Runbook — Sentinel

Everything needed to take Sentinel from a green CI build to a live, TLS-served
product with real Supabase, Redis, Tap Payments, WhatsApp, and SMTP — and to
prove the payment → monitoring → alert path works end to end.

Work top to bottom. Step 0 is not optional.

---

## Step 0 — Rotate the leaked Supabase service-role key (do this first)

`.env.example` **was** committed to the repository containing a real, signed
`service_role` JWT for Supabase project `icvrqotterqoqanjcqkr`, valid until
2036-03-03. The file has since been scrubbed to placeholders, but **git history
still holds the key** and `.env` on this machine may still point at that project.

The `service_role` key bypasses Row Level Security completely. Anyone who read
the public repo before the scrub can read and write every workspace's data.

Nothing else in this runbook matters until this is closed out:

1. Supabase dashboard → **Project Settings → API → Service role** → **Reveal**,
   then rotate/regenerate the key. Cleaner still: create a fresh project
   (Step 2) and abandon `icvrqotterqoqanjcqkr` entirely, which you can do freely
   if it holds no data you need.
2. Put the new key in your local `.env` only. Never in `.env.example`.
3. Rotating invalidates the old key. History cannot be un-published, so treat
   the old key as permanently burned — **rotation, not history rewriting, is the
   fix**.

> The `anon` key is safe to expose by design (it ships to the browser and is
> constrained by RLS). Only the `service_role` key is the emergency.

---

## Step 1 — Provision the host

A single VPS is enough: 2 vCPU / 4 GB RAM / 40 GB disk. Puppeteer and Chromium
are the memory floor — below 2 GB, screenshot capture gets OOM-killed.

```bash
# On a fresh Ubuntu 24.04 host, as root
apt update && apt upgrade -y
curl -fsSL https://get.docker.com | sh          # Docker + compose plugin
apt install -y git ufw

# Firewall: only SSH and web
ufw allow OpenSSH && ufw allow 80 && ufw allow 443 && ufw --force enable

# Deploy as a non-root user
adduser --disabled-password --gecos "" sentinel
usermod -aG docker sentinel
```

Then, as `sentinel`:

```bash
git clone https://github.com/YasenK90/defacement-monitor.git
cd defacement-monitor
cp .env.example .env     # you will overwrite every value below
```

Verify Docker works without sudo: `docker run --rm hello-world`.

---

## Step 2 — Supabase

You are handling this yourself; this is the checklist the app actually requires.

1. **Create the project.** Pick a region near your users (Frankfurt or Bahrain
   for MENA). Save the database password.

2. **Apply migrations, in filename order** — run the idempotent script
   (tracks applied files in a `migration_log` table; re-runs are no-ops; each
   file is one transaction):

   ```bash
   DATABASE_URL="postgresql://…" ./scripts/apply-migrations.sh          # apply pending
   ./scripts/apply-migrations.sh --status                               # what's applied/pending
   ```

   The canonical schema is
   `supabase/migrations/`, **not** `docs/history/db/schema.sql` (that file predates the
   clients→groups rename and has no `profiles` table; applying it produces a
   schema the code cannot run against):

   | Order | File |
   |---|---|
   | 1 | `00000000000001_base_schema.sql` |
   | 2 | `00000000000002_notification_read_tracking.sql` |
   | 3 | `00000000000003_grants.sql` |
   | 4 | `00000000000004_fix_rls_recursion.sql` |
   | 5 | `00000000000005_incident_lifecycle.sql` |
   | 6 | `00000000000006_content_baseline.sql` |
   | 7 | `00000000000007_alert_suppression.sql` |

   ```bash
   # The CLI is a devDependency; `npx supabase` does not resolve it here
   ./node_modules/.bin/supabase link --project-ref <your-ref>
   ./node_modules/.bin/supabase db push
   ```

   Or paste each file into the dashboard SQL editor in that order.

3. **Verify the schema landed.** Table Editor should show ten tables:
   `workspaces`, `memberships`, `groups`, `domains`, `incident_logs`,
   `invoices`, `invitations`, `audit_logs`, `profiles`. RLS must be enabled on
   all nine (the migrations do this; confirm rather than assume).

4. **Provision the storage buckets** by running the script rather than clicking
   through the dashboard:

   ```bash
   npm run setup:storage        # node scripts/ensureBuckets.js
   ```

   It creates `baselines` (reference screenshots per domain) and `incidents`
   (screenshots attached to incidents) as **private** buckets, 5 MB limit,
   `image/png` and `image/jpeg`. It is idempotent, so re-running is safe, and it
   exits non-zero if either bucket is missing afterwards — so it can gate the
   deploy.

   This used to be a manual step, and skipping it produced no error anywhere:
   the code uploaded to a bucket named `screenshots` that nothing created, and
   every failure landed in a bare `catch {}`. Screenshots simply never persisted.
   Run the script; do not create the buckets by hand.

5. **Confirm the signup trigger exists.** `on_auth_user_created` on `auth.users`
   calls `handle_new_user()`, which provisions a workspace plus an owner
   membership. If it is missing, signup returns 500 with
   "Workspace auto-provisioning failed" and deletes the auth user it just made.

6. **Authentication → URL Configuration** → set **Site URL** to your production
   frontend origin (`https://app.yourdomain.com`). Add the same to redirect
   allow-list. Google OAuth is optional; enable it under Providers if wanted.

7. Copy from **Project Settings → API**: Project URL, `anon` key,
   `service_role` key (freshly rotated per Step 0).

---

## Step 3 — Domain and TLS

TLS works as shipped. The `Caddyfile` site address is `{$APP_DOMAIN}`, 443 (and
443/udp for HTTP/3) are mapped in `docker-compose.yml`, and HSTS is set. All you
do is name the domain:

1. Point DNS at the host: an `A` record for `app.yourdomain.com` → your VPS IP.
   Wait for it to resolve (`dig +short app.yourdomain.com`) before starting
   Caddy — ACME validation fails if the name does not resolve to this host.

2. In `.env`, set the hostname Caddy serves:

   ```env
   APP_DOMAIN=app.yourdomain.com
   ```

   Left at the shipped `localhost` default, Caddy issues its own internal
   certificate and skips ACME — fine for a local stack, not for production.

3. After first start, confirm the certificate:
   `curl -sI https://app.yourdomain.com | head -1` → `HTTP/2 200`.
   Caddy renews automatically; certificates persist in the `caddy_data` volume,
   so do not delete that volume casually or you will re-request from scratch and
   can hit Let's Encrypt rate limits (5 duplicate certs per week).

   For Let's Encrypt expiry notices (optional), uncomment the `email` block in
   the `Caddyfile` header and put a real address on it. It is deliberately not
   wired to an environment variable — an empty `{$ACME_EMAIL}` fails to parse and
   stops Caddy from starting. Certificates issue and renew without it; the only
   loss is the notices.

### Custom-domain status pages

Workspaces can serve their status page from their own hostname
(`status.clientname.com`) CNAME'd at `APP_DOMAIN`. Caddy obtains those
certificates **on demand**, gated by the app's ask endpoint: a hostname gets
a certificate only if it is a published, DNS-verified status page — anything
else pointed at this server is declined at the TLS handshake. This gate is
what stops strangers from burning the Let's Encrypt rate limits of your IP.

The flow a workspace owner follows (also in the Settings editor UI):

1. Set the custom domain in Settings → Status page and save. Sentinel shows
   a verification token.
2. Add DNS: either a `CNAME` from `status.clientname.com` →
   `app.yourdomain.com`, or a TXT record
   `_sentinel-verify.status.clientname.com` with value
   `sentinel-verify=<token>`.
3. Click **Check DNS** (or wait for the workspace to retry). Once verified,
   the page serves at `https://status.clientname.com/` with its own
   certificate.

Operator notes:

- Changing the domain in the editor resets verification and rotates the
  token; re-saving with an unchanged domain keeps verification.
- The catch-all site block in the `Caddyfile` serves custom domains the same
  content as the main site; there is nothing to configure per domain.
- Wildcard DNS (`*.clientname.com` → your VPS) is fine but changes nothing:
  every hostname still needs to pass the ask endpoint.

---

## Step 4 — Fill in `.env`

Every value below is read at runtime. `docker-compose.yml` injects
`NODE_ENV=production`, `PORT=3000`, and `REDIS_URL=redis://redis:6379` itself —
do not fight it in `.env`.

| Variable | Value | Notes |
|---|---|---|
| `FRONTEND_URL` | `https://app.yourdomain.com` | CORS allow-list. No wildcards, no trailing slash. A mismatch here is the usual cause of "blocked by CORS" after deploy. |
| `SUPABASE_URL` | `https://<ref>.supabase.co` | From Step 2.7 |
| `SUPABASE_ANON_KEY` | `eyJ…` | Safe to expose; also baked into the frontend bundle |
| `SUPABASE_SERVICE_ROLE_KEY` | `eyJ…` | **Rotated key from Step 0.** Server-side only |
| `SESSION_SECRET` | 64 random chars | `openssl rand -hex 32`. Required in production — the app refuses to boot without it (non-production falls back to a dev value) |
| `ADMIN_EMAILS` | `you@yourdomain.com` | Comma-separated. Grants `/admin` and `/api/admin/*`. Must match the signup email exactly, lowercased |
| `TAP_SECRET_KEY` | `sk_test_…` then `sk_live_…` | Start in test mode |
| `TAP_PUBLIC_KEY` | `pk_test_…` | |
| `TAP_WEBHOOK_SECRET` | optional | Legacy alternative HMAC key for webhook verification; `TAP_SECRET_KEY` is the documented one |
| `TAP_CURRENCY` | `USD` (or `AED`/`SAR`) | Must be enabled on your Tap account |
| `TAP_REDIRECT_URL` | `https://app.yourdomain.com/billing/success` | Where Tap returns the user post-3DS |
| `WEBHOOK_URL` | `https://app.yourdomain.com/api/billing/webhook` | Replace the ngrok placeholder |
| `WHATSAPP_ACCESS_TOKEN` | `EAA…` | Meta Cloud API. Use a permanent System User token, not a 24h test token |
| `WHATSAPP_PHONE_NUMBER_ID` | numeric | From Meta → WhatsApp → API Setup |
| `SMTP_HOST` / `PORT` / `USER` / `PASS` / `FROM` | your provider | Gmail needs an App Password, not the account password |
| `LOG_LEVEL` | `info` | `debug` in production is very noisy |
| `MONITOR_CRON` | `*/5 * * * *` | Check cadence |
| `DEFACEMENT_THRESHOLD` | `40` | % visual variance that counts as defacement |
| `SSL_WARNING_DAYS` | `14` | Days before expiry to warn |
| `MAX_CONCURRENT_CHECKS` | `5` | Raise only with more RAM — each check may spawn Chromium |

### One gotcha worth knowing before you build

The frontend is a **static bundle**. `SUPABASE_URL` and `SUPABASE_ANON_KEY` are
baked in at image-build time via build args (see `docker-compose.yml` →
`frontend.build.args`). Changing them in `.env` afterwards has no effect on the
running SPA until you rebuild:

```bash
docker compose build --no-cache frontend && docker compose up -d frontend
```

---

## Step 5 — Bring it up

```bash
cd ~/defacement-monitor
docker compose build            # first build pulls Chromium; expect 5-10 min
docker compose up -d
docker compose ps               # all five services should be healthy
```

Five services: `redis`, `api`, `worker`, `frontend`, `caddy`. The worker starts
only after `api` reports healthy, and `api` only after `redis` does — a stuck
startup usually means Redis never passed its healthcheck.

```bash
# Watch for boot errors
docker compose logs -f api worker | head -50

# Direct health check, bypassing Caddy
docker compose exec api curl -sf http://localhost:3000/health && echo OK

# Through Caddy + TLS
curl -sf https://app.yourdomain.com/health && echo OK
```

### The worker is a separate process — confirm it is actually running

The monitoring worker (`src/worker/processor.js`) is its own container. It is the
thing that does the product. If `api` is up and `worker` is not, the app looks
fine and monitors nothing.

```bash
docker compose ps worker                          # State must be "Up (healthy)"
docker compose logs worker | grep -i "scheduler"  # expect "Starting domain-check scheduler"
docker compose logs worker | grep -i "heartbeat"  # expect "Worker heartbeat started"
```

The worker publishes a liveness heartbeat to Redis every
`WORKER_HEARTBEAT_INTERVAL_MS` (default 30s) under a TTL of three intervals, so a
dead worker's key expires on its own and absence is the signal. Two ways to read
it:

```bash
# Worker liveness plus the last scheduling cycle's counts
curl -s https://app.yourdomain.com/health | jq .worker

# 503 once the heartbeat goes stale — point your uptime monitor HERE
curl -si https://app.yourdomain.com/health/worker | head -1
```

`/health` deliberately stays 200 when the worker is down: it is the `api`
container's own healthcheck, and `worker` declares
`depends_on: api: service_healthy`, so failing it would block the worker from
restarting. `/health/worker` is the endpoint that goes red.

The container healthcheck reads the same heartbeat rather than `pgrep`, because a
worker hung on a Puppeteer page keeps its PID and would pass a process check
forever while checking nothing.

The scheduler runs once at startup and then on `MONITOR_CRON`, and only enqueues
domains whose workspace is `trialing` or `active` — a `past_due` workspace is
skipped by design, which is a common "why did checks stop" answer.

---

## Step 6 — Configure Tap Payments

1. Tap dashboard → **Webhooks** → add endpoint
   `https://app.yourdomain.com/api/billing/webhook`, subscribed to charge
   events. Verification uses `TAP_SECRET_KEY` (Tap signs with an HMAC over
   ordered payload fields — the "hashstring" scheme — keyed with the Secret
   API Key; `TAP_WEBHOOK_SECRET` is accepted as a legacy alternative key).
   Annual billing: checkout passes the cycle in the charge reference
   (`ws::tier::annual`); the webhook extends the period 365 days instead of
   30 and the renewal cron charges the annual price.

2. The webhook route is deliberately **unauthenticated** — Tap has no session.
   It is protected by re-fetching the charge from the Tap API and verifying the
   signature over the raw body. `server.js` mounts
   `express.raw()` on that path *before* `express.json()`; if you ever reorder
   middleware there, signature verification breaks silently.

3. Plans are defined in code (`src/config/plans.js`), not in Tap: Starter
   (free, 10 domains), Professional ($49, 50), Enterprise ($149, 200). If you
   change prices, change them there — `GET /api/billing/plans` is the source the
   frontend reads.

4. Stay in **test mode** (`sk_test_…`) until the end-to-end test in Step 8
   passes. Switch to live keys and re-run the payment leg once.

---

## Step 7 — Configure WhatsApp and SMTP

**WhatsApp (Meta Cloud API).** Alerts send an image plus a caption. Two things
bite here:

- Use a **permanent System User token**. The default token in Meta's test UI
  expires in 24 hours, and alerts will simply stop with a 401 in the worker log.
- Outside the 24-hour customer-service window, Meta only allows **approved
  template messages**. Free-form alert text to a number that has not messaged
  you recently will be rejected. For internal alerting to your own number,
  message the business number once to open the window; for customer-facing
  alerts, submit a template for approval.

- **Status-page subscriber copies (WhatsApp)** are template-only by
  construction: business-initiated sends outside the 24h window are rejected
  otherwise. Register ONE template in Meta Business Manager (e.g.
  `sentinel_incident_alert`, body with four variables in this order:
  `{{1}}` page/workspace name, `{{2}}` monitored domain URL, `{{3}}` incident
  type, `{{4}}` severity), submit it for approval, then set in `.env`:

  ```env
  WHATSAPP_ALERT_TEMPLATE=sentinel_incident_alert
  WHATSAPP_ALERT_TEMPLATE_LANGUAGE=en_US
  ```

  Until both are set, subscriber WhatsApp copies are skipped (logged, not
  failed) — the workspace's own WhatsApp alerts are unaffected.

**Stack-CVE awareness (migration 36).** The worker fingerprints each
monitored site's software stack (from data the check already captures —
response headers + rendered HTML — no extra requests) and matches it against
the CISA KEV catalog (free JSON, no key). A known-exploited match opens one
`vulnerable_stack` incident and alerts through the normal channels; high/
critical matches without known exploitation show in the UI and PDF but never
page. Env:

```env
CVE_FEED_ENABLED=true          # kill switch (default on)
CVE_FEED_CRON=0 5 * * *        # daily KEV poll, Dubai time
KEV_FEED_URL=                  # override the CISA feed URL (optional)
NVD_API_URL=                   # override the NVD detail API (optional)
```

**SMTP.** Used for per-incident emails and the weekly PDF report. Gmail requires
an App Password with 2FA enabled. Verify from inside the container, where DNS
and egress actually apply:

### Sending-domain identity (do not skip for production)

Alert email lands in CLIENT inboxes — Gmail and Outlook will junk it unless
your sending domain proves identity. Set all three DNS records for the domain
in `SMTP_FROM`:

1. **SPF** — a TXT record authorizing your SMTP host to send for the domain:
   `v=spf1 a mx include:<your-smtp-provider> ~all` (for a self-hosted VPS,
   `a` covers it; Gmail/Google Workspace sending needs `include:_spf.google.com`).
2. **DKIM** — enable signing on your SMTP provider (or `opendkim` on the VPS)
   and publish the selector's public key as a TXT record.
3. **DMARC** — start with monitoring: `_dmarc` TXT
   `v=DMARC1; p=none; rua=mailto:dmarc@yourdomain.com`, then tighten to
   `p=quarantine` once reports show legitimate mail passing.

Alignment rule: `SMTP_FROM` must be on the SAME domain the SPF/DKIM records
protect — a `from` address that doesn't match the signing domain is the
classic reason alert mail vanishes. The incident emails carry RFC 8058
`List-Unsubscribe` headers on status-page subscriber copies (one-click), and
every email carries a plain-text part — both are spam-score inputs, so keep
them intact if you touch the templates.

```bash
docker compose exec api node -e "
  require('dotenv').config();
  const nm=require('nodemailer');
  nm.createTransport({host:process.env.SMTP_HOST,port:+process.env.SMTP_PORT,
    secure:false,auth:{user:process.env.SMTP_USER,pass:process.env.SMTP_PASS}})
    .verify().then(()=>console.log('SMTP OK')).catch(e=>console.error('SMTP FAIL',e.message));
"
```

Many VPS providers block outbound port 25; use 587 with STARTTLS (the default
here) or 465. If `verify()` hangs rather than failing, it is a blocked port.

---

## Step 8 — End-to-end verification with real services

Run these in order. Each step has an observable pass condition; do not move on
from a step that did not produce it.

### 8.1 Signup and workspace provisioning

1. Visit `https://app.yourdomain.com` → the landing page renders.
2. Sign up with your `ADMIN_EMAILS` address.
3. **Pass:** you land on `/dashboard` and see the "Add your first domain" card
   directly under the page title.
4. Confirm in Supabase: one row in `workspaces`, one in `memberships` with
   `role = 'owner'`, one in `profiles`.
5. **Pass:** the sidebar shows an **Admin** section (proves `ADMIN_EMAILS`
   matched).

### 8.2 First monitored domain — the core loop

1. Click **Add your first domain** → the add form opens immediately (the CTA
   deep-links to `/domains?add=1`).
2. Enter a domain you control and can take down deliberately.
3. **Pass:** the row appears with status pending.
4. Open the domain → **Check Now**.
5. **Pass, within ~30s:** status becomes healthy, "last checked" populates, and
   a **baseline screenshot** renders on the page. A missing screenshot means the
   `baselines` bucket is absent or misconfigured — re-run `npm run setup:storage`
   (Step 2.4) and check the worker log for `Screenshot upload failed`, which now
   reports the bucket and path instead of failing silently.
6. Confirm in Supabase Storage: an object under
   `<workspace>/<domain>/<ts>.png` **inside the `baselines` bucket** (the bucket
   name is no longer repeated in the object path).

### 8.3 Scheduled monitoring (not just on-demand)

1. Wait for one `MONITOR_CRON` tick (≤5 min).
2. ```bash
   docker compose logs worker | grep -i "scheduling cycle"
   ```
3. **Pass:** a cycle logged without you clicking anything, and
   `domains.last_checked_at` advanced.

### 8.4 Downtime detection → alert

1. Take the domain offline (stop its web server, or point DNS at a black hole).
2. Wait for two cycles — the double-tap retry waits `DOUBLE_TAP_DELAY_MS`
   (30s) before confirming, so a single failed check does not alert.
3. **Pass, all four:**
   - `incident_logs` gains a `downtime` row with severity `high`
   - an **email** arrives at the workspace address
   - a **WhatsApp** message arrives with a screenshot
   - the **notification bell** in the sidebar shows a red dot, and opening it
     lists the incident and clears the dot
4. Bring the domain back up → **Pass:** status returns to healthy.

### 8.5 Defacement detection

1. Change the monitored page's visible content substantially — more than
   `DEFACEMENT_THRESHOLD` (40%) of the rendered pixels.
2. Wait one cycle.
3. **Pass:** a `defacement` incident with severity `critical`, plus email and
   WhatsApp alerts carrying the *changed* screenshot and a variance percentage.
4. Reset the baseline from the domain page → **Pass:** subsequent checks are
   clean against the new baseline.

### 8.6 Payment path (test mode first)

1. Go to **Billing** → upgrade to Professional.
2. Complete Tap's 3DS flow with a Tap test card.
3. **Pass, all four:**
   - Tap dashboard shows a captured charge
   - `docker compose logs api | grep -i webhook` shows the webhook received and
     signature-verified
   - `workspaces.subscription_status = 'active'`, `plan_tier = 'professional'`,
     `max_domains = 50`
   - an `invoices` row exists and appears at `/billing/invoices` with a receipt
     link
4. Cancel → **Pass:** `cancel_at_period_end = true`, features still available.
   Reactivate → **Pass:** the flag clears.
5. Repeat step 1–3 **once with live keys** before taking real customers.

### 8.7 Plan limits actually bind

1. On Starter (10 domains), add domains up to the limit.
2. **Pass:** the 11th is rejected with a limit error, not silently accepted.

### 8.8 Multi-tenant isolation (do not skip — this is the whole security model)

1. Sign up a second workspace with a different email.
2. From that account, request the first workspace's domain by ID:
   `GET /api/domains/<other-workspace-domain-id>`.
3. **Pass:** 404 or 403, never the record. RLS plus the workspace middleware
   should make this impossible; `tests/security/idor.test.js` covers it in CI,
   but verify once against real data.

### 8.9 Weekly report

`REPORT_CRON` is Monday 09:00 Dubai. Rather than waiting:

```bash
docker compose exec api node -e "
  require('dotenv').config();
  require('./src/alerts/pdfReport').generateWeeklyReports()
    .then(()=>console.log('report run complete'));
"
```

**Pass:** a white-labeled PDF arrives by email. It follows the workspace's
notification language — Arabic workspaces get an RTL report rendered by
Chromium with the same font pairing the web app ships.

### 8.10 Alert language follows the workspace setting

1. **Settings → Notification language → العربية.** This is the *workspace*
   control, not the personal UI-language one directly above it; they are
   deliberately separate, because a shared inbox has one language.
2. Trigger a downtime incident again (§8.4).
3. **Pass:** the incident email arrives in Arabic, right-aligned, with the
   domain and timestamp still reading left-to-right rather than transposed. The
   WhatsApp caption is Arabic too.
4. **Pass:** the URL in the email is the real hostname. If bidi isolation were
   missing, `example.com/login` would render with its parts reordered — the
   reader would see a different address than the one that went down, which is
   worse than an untranslated alert.
5. Set it back to English and confirm the next alert follows.

---

## Step 9 — Operations

### Deploying an update

```bash
cd ~/defacement-monitor
git pull
docker compose build
docker compose up -d
docker compose ps
```

If the change touched the frontend's Supabase build args, add
`--no-cache frontend` to the build (see Step 4).

### Logs

```bash
docker compose logs -f api          # requests, billing, webhooks
docker compose logs -f worker       # check cycles, detections, alert sends
docker compose logs -f caddy        # TLS issuance, proxy errors
```

Logs are structured JSON in production (Pino). Pipe through `jq` for filtering:
`docker compose logs worker --no-log-prefix | jq 'select(.level >= 40)'`.

### Backups

Supabase handles Postgres backups on paid plans — check the retention on your
tier. Two things Supabase does **not** cover:

- **Storage buckets** (`baselines`, `incidents`) — screenshots. Losing baselines
  means every domain re-baselines on next check and you lose defacement history
  comparison points.
- **`.env`** — keep it in a password manager. It is gitignored, so a lost host
  means reconstructing every credential.

The `redis_data` volume holds only queue state and rate-limit counters; it is
safe to lose.

### End-to-end tests against this stack

The E2E suite (`npm run test:e2e` at the repo root) runs against a REAL
stack — this one, ideally a staging copy. Set `E2E_BASE_URL` (repo variable
or env) and, for the authenticated specs, `E2E_EMAIL`/`E2E_PASSWORD` of a
**throwaway account on that stack** — never a production workspace. CI's
`e2e` job runs automatically once the `E2E_BASE_URL` repo variable exists.

```bash
E2E_BASE_URL=https://app.yourdomain.com npm run test:e2e
```

### Adding a second region

Everything the multi-region logic needs already ships; a second region is a
deployment task, not a code change:

1. **Deploy the stack** on the second VPS (same compose file) with its own
   Redis. Both hosts point at the SAME Supabase project — the shared database
   is what carries probe observations between regions (migration 27,
   `probe_observations`).
2. **Name the regions on both hosts** in `.env`:
   `CHECK_REGIONS=primary,fra` (identical list everywhere — the confirmation
   threshold derives from it).
3. **Name each host's own region**: the primary host sets
   `WORKER_REGION=primary`, the second host `WORKER_REGION=fra`. Each worker
   consumes only its own region's queue (`domain-checks:primary`,
   `domain-checks:fra`) — a job labeled `fra` must execute from the fra
   vantage, or the label lies about where the check ran. The scheduler on
   either host can enqueue for all regions; workers pick up their own.
4. **Apply migrations on the shared DB** (27 included) before starting the
   second worker.
5. **Restart both stacks.** From then on: downtime/defacement/dns_change
   incidents require `REGIONS_CONFIRM_MIN` distinct regions inside the
   confirmation window before alerts page anyone; a single region's network
   fault stays `suspected`. Single-region behavior is byte-identical to the
   pre-region product.

Verify after the second host is up: both workers log their region at startup,
`/metrics` on each host carries `sentinel_region_info{region=…}`, and a test
domain's downtime alert fires only when both regions agree.

### Known operational gaps

These are real and worth knowing before customers hit them:

| Gap | Consequence |
|---|---|
| ~~No screenshot retention policy~~ | Closed: the daily retention cron sweeps incident screenshots (90d), resolved incident rows (365d), audit rows (365d), probe observations (30d) and check results (90d). Tune via SCREENSHOT_RETENTION_DAYS / INCIDENT_ROW_RETENTION_DAYS / AUDIT_RETENTION_DAYS / CHECK_RESULT_RETENTION_DAYS in `.env`. |
| ~~Weekly PDF report is English-only~~ — closed | The report is now an HTML template printed by Chromium (`src/alerts/pdfReport.js`), which shapes and reorders Arabic natively; labels follow `workspace.locale` and fonts are inlined from `fonts/`. |
| Single host, single region | One VPS is a single point of failure, and checks originate from one network vantage point (occasional false-positive downtime). |

**Worker liveness is covered** — point an uptime monitor at
`https://app.yourdomain.com/health/worker`, which returns 503 once the heartbeat
goes stale. That is the one alert worth wiring before customers arrive: every
other failure is visible in the UI, but a dead worker is not.

---

## Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| `Error: .keys required.` on boot | `SESSION_SECRET` unset in production | Set it. Non-production has a fallback; production intentionally does not. |
| `supabaseUrl is required` on boot | `.env` not loaded or `SUPABASE_URL` empty | Confirm `env_file: .env` resolves and the file is in the compose working dir. |
| Frontend loads, every API call fails CORS | `FRONTEND_URL` ≠ the browser's origin | Match exactly, including scheme and no trailing slash. |
| Login works, then all requests 401 | Frontend built with a different Supabase project than the API uses | Rebuild frontend with matching build args (Step 4). |
| Signup returns 500 "Workspace auto-provisioning failed" | `on_auth_user_created` trigger missing | Re-apply `00000000000001_base_schema.sql`. |
| Domains stay pending forever | Worker not running, or workspace is `past_due` | `curl -s .../health/worker`; check `workspaces.subscription_status`. |
| `worker` container shows unhealthy | Heartbeat stale: worker wedged, or Redis unreachable from it | `docker compose logs worker`; `curl -s .../health \| jq .worker` for the last cycle counts. |
| Checks run but no screenshot | Storage bucket missing, or Chromium OOM | `npm run setup:storage` (exits non-zero if a bucket is absent); `docker compose logs worker` for `Screenshot upload failed` or OOM; raise RAM or lower `MAX_CONCURRENT_CHECKS`. |
| Caddy serves HTTP, never HTTPS | `APP_DOMAIN` left at `localhost`, or DNS not resolving | Set `APP_DOMAIN` to the real hostname in `.env`; `dig +short` it. |
| Caddy TLS fails repeatedly | DNS not resolving to this host, or rate-limited | `dig +short app.yourdomain.com`; wait out the Let's Encrypt limit (5 duplicate certs/week). |
| WhatsApp alerts stop after a day | Meta test token expired | Use a permanent System User token. |
| WhatsApp returns 400 on send | Outside 24h window, template not approved | Message the business number, or get a template approved. |
| Email `verify()` hangs | VPS blocks the SMTP port | Use 587, or ask the provider to unblock. |
| Webhook received but subscription unchanged | Signature verification failing | Confirm `TAP_SECRET_KEY` matches the Tap account (the hashstring key); confirm `express.raw()` still precedes `express.json()` for that path in `server.js`. |
| Rate limiter returns 429 unexpectedly | Redis unreachable → in-memory fallback with per-process counters | `docker compose logs api \| grep "in-memory fallback"`; fix Redis. |

---

## Pre-launch checklist

Copy this into an issue and tick it off.

- [ ] Step 0: `service_role` key rotated; `.env.example` scrubbed and committed
- [ ] Supabase project created; all seven migrations applied in order
- [ ] Ten tables present, RLS enabled on all ten
- [ ] `npm run setup:storage` run and exited 0 (`baselines` + `incidents`, private)
- [ ] `on_auth_user_created` trigger verified
- [ ] Supabase Site URL set to the production origin
- [ ] DNS A record resolves to the host
- [ ] `APP_DOMAIN` set to the real hostname in `.env`
- [ ] `https://.../health` returns 200 over a valid certificate
- [ ] `.env` complete; `SESSION_SECRET` generated; `ADMIN_EMAILS` set
- [ ] All five containers healthy, worker included
- [ ] `/health/worker` returns 200, and an uptime monitor is pointed at it
- [ ] 8.1 signup + provisioning
- [ ] 8.2 first domain + baseline screenshot
- [ ] 8.3 scheduled cycle observed
- [ ] 8.4 downtime → email + WhatsApp + bell
- [ ] 8.5 defacement detected
- [ ] 8.6 payment path in test mode, then once live
- [ ] 8.7 plan limit enforced
- [ ] 8.8 cross-workspace access denied
- [ ] 8.9 weekly PDF delivered
- [ ] 8.10 alerts follow the workspace notification language
- [ ] Backup plan for storage buckets and `.env`
- [ ] Tap switched to live keys

Related: [`README.md`](../README.md) for local development,
[`CURRENT_STATE.md`](../CURRENT_STATE.md) for feature and gap status,
[`THREAT_MODEL.md`](../THREAT_MODEL.md) for the security posture,
[`LOCAL_DEPLOYMENT_GUIDE.md`](../LOCAL_DEPLOYMENT_GUIDE.md) for a local Docker run.









