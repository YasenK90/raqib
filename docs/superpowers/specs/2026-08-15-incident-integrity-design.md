# Incident Integrity — Lifecycle & Evidence

**Created:** 2026-08-15
**Branch:** `feat/incident-integrity`
**Status:** Draft, pending user review
**Position:** Sub-project 0 of the P1 set — prerequisite for four of the seven P1 items

---

## Problem

Two silent-correctness defects sit in the incident record. Neither throws, neither
appears in logs, and both make downstream features either impossible or dishonest.

### Incidents are never resolved and never deduplicated

`resolved_at` is written nowhere in `src/` — it is only ever read. `logIncident`
(`src/worker/processor.js:125`) inserts unconditionally, with no lookup for an
already-open incident on the same domain. Three consequences:

1. **Duplicate rows.** A domain down for a day produces 288 `downtime` rows. A
   certificate 13 days from expiry produces 288 `ssl_warning` rows per day, every
   day, until it is renewed.
2. **Duplicate alerts.** Each of those rows fires its own email
   (`processor.js:266-279`) and, for defacement, its own WhatsApp message
   (`processor.js:337-346`). The alert channel is the spam channel.
3. **A wrong uptime number.** `src/routes/domains.js:491` reads a null
   `resolved_at` as "still down through now". Because nothing is ever resolved, a
   single five-minute outage last week makes `GET /api/domains/:id/uptime` report
   0% uptime for that day and every day since — the per-day clamp at line 517
   pins each subsequent day to the full 1440 downtime minutes. The chart on the
   domain page is showing a fabricated figure today.

### Screenshots are never stored

Every upload call site targets a bucket named `screenshots` —
`processor.js:133`, `processor.js:299`, `baselines.js:104`. No migration creates
that bucket, and `docs/DEPLOYMENT.md:100` instructs the operator to create
`baselines` and `incidents` instead. So every upload fails. The failures are
swallowed: `processor.js:143` is a bare `catch {}`, and each success path is
guarded by `if (!error)`, so `screenshot_url` is simply left null and the check
reports success.

There is a second layer beneath the bucket-name mismatch. The code calls
`getPublicUrl` on buckets the runbook provisions as **private**, so even with the
correct bucket name the stored URL would 400 on fetch.

Defacement *detection* is unaffected — the perceptual hash is computed in memory
from the screenshot buffer — but no visual evidence has ever persisted. The
"better incident/evidence UI" item on the P1 list has no evidence to render.

### A dead duplicate of the check pipeline

`src/worker/monitor.js` is 476 lines reimplementing the entire check pipeline,
reachable only through `npm run worker:legacy`. It is already broken: the July
implementation notes (`docs/superpowers/plans/2026-07-28-beyond-agencies.md:1134`)
record it inserting an `agency_id` column that migration 003 dropped, and writing
screenshots to `incidents/undefined/…`. Every remaining P1 item modifies the check
pipeline. Two copies means each change is written twice or the copy rots further
into a trap for the next reader.

---

## Goals

- An incident has explicit lifecycle state, and exactly one open incident exists
  per `(domain, type)` at a time.
- Recovery closes uptime and SSL incidents automatically. Defacement is settled by
  a person, because it cannot honestly close itself.
- Repeat detections update the existing incident rather than creating another one,
  and do not re-notify.
- `GET /api/domains/:id/uptime` returns correct percentages.
- An incident that claims a screenshot has one; when it does not, it says so.
- One copy of the check pipeline.

## Non-goals

Deferred deliberately, each to a named later sub-project:

- Notification cadence, quiet hours, severity thresholds, escalation ladders, and
  maintenance-window suppression → **sub-project 2**. This spec notifies once on
  open and once on auto-resolve, and that is all.
- Slack and Telegram transports → **sub-project 3**.
- Screenshot retention sweeps and storage-cost limits → **sub-project 4**.
- The real incident and evidence UI — diff views, before/after comparison,
  timelines → **sub-project 5**. This spec ships only the controls needed to
  reach the new states from a browser.
- HTML/DOM content detection → **sub-project 1**.

---

## Design — Incident lifecycle

### Schema

`incident_logs` gains:

| Column | Type | Notes |
|---|---|---|
| `status` | `TEXT NOT NULL DEFAULT 'open'` | `CHECK (status IN ('open','acknowledged','resolved'))` |
| `acknowledged_at` | `TIMESTAMPTZ` | Set on transition to `acknowledged` |
| `acknowledged_by` | `UUID REFERENCES auth.users(id)` | Nullable; null when resolution was automatic |
| `resolution` | `TEXT` | `CHECK (resolution IN ('recovered','accepted','false_positive'))`, null while open |
| `last_seen_at` | `TIMESTAMPTZ NOT NULL DEFAULT NOW()` | Bumped by each repeat detection |
| `occurrence_count` | `INT NOT NULL DEFAULT 1` | Incremented by each repeat detection |

`resolved_at` is kept as-is rather than replaced. It is the column the uptime
computation already reads, and keeping it means that code becomes correct by
being fed real values instead of being rewritten. `status` is the queryable
state; `resolved_at` is the timestamp. The invariant
`(status = 'resolved') = (resolved_at IS NOT NULL)` is enforced by a table
`CHECK`, so the two cannot drift.

Dedup is enforced structurally, not in application code:

```sql
CREATE UNIQUE INDEX idx_incidents_one_open
    ON incident_logs (domain_id, type)
    WHERE status <> 'resolved';
```

A partial unique index rather than a read-then-insert guard, because
`MAX_CONCURRENT_CHECKS` is 5 by default and an on-demand check
(`POST /api/domains/:id/check`, priority 1) can run concurrently with a scheduled
one for the same domain. A check-then-insert would race; the index cannot.

Backfill: none required. The product has never been deployed, and every existing
`resolved_at` and `screenshot_url` value is null.

### Transitions

`logIncident` becomes an upsert against the open incident for
`(domain_id, type)`:

- **No open incident** → insert with `status = 'open'`, `occurrence_count = 1`,
  and notify.
- **Open incident exists** → update `last_seen_at`, increment
  `occurrence_count`, merge fresh values into `details`, and **do not notify**.
  Severity is raised if the new detection is more severe, never lowered.

The unique index treats `acknowledged` as open, so a repeat detection on an
acknowledged incident updates that row and **leaves it acknowledged** — a known
outage that is still down has not become news again. Only sub-project 2's
escalation ladder will have grounds to change that.

Once an incident is resolved it is final. The index excludes resolved rows, so a
condition that recurs later opens a **new** incident rather than reviving the old
one. Incident history stays a sequence of discrete events, which is what the
uptime computation walks.

Recovery, evaluated when a check passes:

| Type | On a passing check |
|---|---|
| `downtime` | Auto-resolve: `status='resolved'`, `resolved_at=now()`, `resolution='recovered'`. Notify once. |
| `ssl_warning` | Auto-resolve when `daysRemaining >= SSL_WARNING_DAYS` (renewal), `resolution='recovered'`. Notify once. |
| `ssl_expiry` | Auto-resolve when the certificate is valid again, `resolution='recovered'`. Notify once. |
| `defacement` | **Never auto-resolves.** See below. |

### Why defacement is different

After a real defacement the current hash keeps differing from the stored
baseline indefinitely. A "passing" visual check can therefore only occur *after*
somebody has already reset the baseline. Auto-resolving on a passing check would
be a no-op dressed up as automation: the resolution would always trail the human
action that caused it, while implying the system noticed recovery on its own.

So a defacement incident is settled by a person, two ways:

- **Accept the change** — the page legitimately changed (a redesign, a deploy).
  Resets the baseline and resolves the incident with `resolution='accepted'`.
- **False positive** — the detection was wrong (a carousel, an ad slot, a
  cookie banner). Resolves with `resolution='false_positive'` and leaves the
  baseline untouched.

Resetting a baseline through the existing `POST /api/baselines/:id/reset`
resolves any open defacement for that domain as a side effect, with
`resolution='accepted'`. There is exactly one way for a baseline to change, so
the two paths cannot disagree about state.

### The `acknowledged` state

`acknowledged` means an operator has seen the incident but it is not settled — a
known outage being worked. It suppresses re-notification without closing the
record, and it is the hook sub-project 2's escalation ladder will read to decide
whether to keep escalating. This spec sets and displays it; it does not yet act
on it beyond notification suppression, since there is no re-notification to
suppress until sub-project 2 introduces one.

### Notification policy in this sub-project

Once on open. Once on auto-resolve. Never on a repeat occurrence, and never on a
human-driven resolution — the person who clicked it does not need an email about
it. Cadence, channel selection, thresholds, quiet hours, and escalation are
sub-project 2's design, deliberately not sketched here so they are not designed
twice.

---

## Design — Evidence persistence

### Buckets become a migration

A migration inserts `baselines` and `incidents` into `storage.buckets` — private,
5 MB limit, `image/png` and `image/jpeg` — together with their RLS policies,
replacing the manual step at `docs/DEPLOYMENT.md:100`.

Provisioning that can be silently skipped will be. It already has been: the code
and the runbook disagree today, and the disagreement produced no error anywhere.
Putting buckets in a migration makes a fresh environment correct by construction.

Two buckets rather than one `screenshots` bucket with path prefixes, because
sub-project 4's retention rule differs by kind — incident screenshots age out,
baselines must never be swept. Separating them at the bucket makes that invariant
structural instead of a path-prefix string match that a future refactor can get
wrong.

### Store paths, sign at read time

| Table | Old column | New column |
|---|---|---|
| `incident_logs` | `screenshot_url` | `screenshot_path` |
| `domains` | `baseline_screenshot_url` | `baseline_screenshot_path` |

`getPublicUrl` on a private bucket returns a URL that 400s on fetch, so it is
replaced by `createSignedUrl` generated when the record is read, not when it is
written. Signed URLs expire and therefore cannot be stored.

Lists are signed in batch with `createSignedUrls` — a 25-row incident page is one
signing call, not 25.

The API response field stays named `screenshot_url` and still carries a URL, so
`frontend/src/pages/DomainDetail.jsx:400-505` needs no change. Storage stops
lying about what it holds; the wire contract is unchanged.

**TTL: one hour.** Long enough to cover a page session including an image opened
in a new tab; short enough that a URL pasted into a chat stops working.

### Failures get reported

`processor.js:143` becomes a logged error carrying bucket and path, and the
incident records `details.evidence_error` so the UI can state that the screenshot
is unavailable rather than rendering an empty region indistinguishable from
"nothing happened".

A failed upload does not fail the check or drop the incident. The incident is the
more important record; degraded evidence beats no incident. But it is never
silent again.

---

## Design — Removing the legacy worker

Delete `src/worker/monitor.js` and the `worker:legacy` entry in `package.json`.

Verified unreferenced: no import from `src/`, `tests/`, `server.js`, `Dockerfile`,
`docker-compose.yml`, or `.github/workflows/`. The only mentions outside
`package.json` are in historical planning documents, which git preserves anyway.
This lands as the first, isolated commit so that a bisect can distinguish "the
deletion broke something" from every subsequent behavioural change.

---

## Frontend scope

The minimum needed to reach the new states from a browser. The real incident and
evidence UI is sub-project 5.

- `Incidents.jsx` — a status column, and `resolution` shown on resolved rows.
- `DomainDetail.jsx` — on the incident rows: **Acknowledge** for any open
  incident; **Accept change** and **False positive** on open defacement
  incidents. Both defacement actions confirm before firing, since accepting
  rewrites the baseline the whole detector compares against.
- "Screenshot unavailable" rendered where `details.evidence_error` is set.
- All new strings go through `t()` in both `en` and `ar` catalogs — the i18n
  policy tests fail on hardcoded strings, so this is enforced rather than
  remembered.

---

## API changes

| Endpoint | Change |
|---|---|
| `GET /api/incidents` | Response gains `status`, `resolution`, `occurrence_count`, `last_seen_at`. `screenshot_url` is now signed at read time. New optional `status` query filter, whitelisted like the existing `type` and `severity` filters. |
| `POST /api/incidents/:id/acknowledge` | New. Any member. `open` → `acknowledged`. |
| `POST /api/incidents/:id/resolve` | New. Owner/admin. Body `{ resolution: 'accepted' \| 'false_positive' }`, defacement only. `accepted` resets the baseline. |
| `GET /api/baselines/:id` | `screenshot_url` signed at read time. |
| `POST /api/baselines/:id/reset` | Also resolves any open defacement for the domain, `resolution='accepted'`. |
| `GET /api/domains/:id/uptime` | Unchanged code; correct output for the first time. |

Role gating follows the existing pattern: acknowledging is a member action
because seeing an incident is not a privileged act, while resolving a defacement
mutates the baseline and so matches the owner/admin gate already on
`POST /api/baselines/:id/reset`.

---

## Testing

Test-driven throughout. The uptime test in particular must be written first and
shown failing against `main`, because it pins down a number the product reports
incorrectly today — writing it afterwards would only confirm whatever the new
code happens to do.

**Lifecycle**

- The partial unique index rejects a second open incident for the same
  `(domain_id, type)`.
- A repeat detection increments `occurrence_count` and bumps `last_seen_at`
  without inserting a row.
- A repeat detection sends no notification.
- A repeat detection raises severity when the new detection is more severe, and
  leaves it alone when less severe.
- A passing check resolves an open `downtime` incident with
  `resolution='recovered'` and notifies once.
- A passing check leaves an open `defacement` incident open.
- `ssl_warning` resolves on renewal past the `SSL_WARNING_DAYS` boundary.
- `POST /api/baselines/:id/reset` resolves an open defacement as `accepted`.
- `POST /api/incidents/:id/resolve` with `false_positive` leaves
  `domains.baseline_hash` unchanged.
- The `CHECK` constraint rejects `status='resolved'` with a null `resolved_at`,
  and `status='open'` with a non-null one.
- A repeat detection on an `acknowledged` incident leaves it `acknowledged`.
- A condition recurring after resolution opens a new incident rather than
  reviving the resolved one.
- Concurrency: two simultaneous `logIncident` calls for one domain and type
  produce one row.

**Uptime regression**

- One resolved five-minute outage yields ~99.65% for that day and 100% for every
  subsequent day. Fails against `main`, where it returns 0% throughout.
- An unresolved outage still counts through `now()` — the existing behaviour is
  correct for genuinely ongoing incidents and must survive.

**Evidence**

- Upload targets the `incidents` bucket, at `{workspace}/{domain}/{ts}.png`.
- A read returns a signed URL, not a public one.
- A list response signs in one batched call.
- Upload failure logs at error level, sets `details.evidence_error`, and still
  writes the incident.
- Baseline reset stores a path and returns a signed URL.

**Authorization**

- A member can acknowledge; a member cannot resolve a defacement.
- Neither endpoint reaches an incident in another workspace — the existing RLS
  path, asserted for the new routes.

The 17 known-failing baseline Jest tests stay excluded from the pass criteria.
Both suites (backend and frontend) and lint must be green, and CI covers all
three jobs.

---

## Implementation sequence

1. Delete `src/worker/monitor.js` and its npm script. Isolated commit.
2. Migration: incident state columns, `CHECK` constraints, partial unique index,
   column renames, bucket provisioning with RLS.
3. Worker: dedup upsert in `logIncident`, auto-resolve on recovery, severity
   escalation.
4. Worker: bucket names, path storage, loud upload failures.
5. API: signed URLs on read, status in responses, acknowledge and resolve
   endpoints, resolve-on-baseline-reset.
6. Frontend: status display and the acknowledge / accept / false-positive
   controls, with `en` and `ar` strings.
7. `docs/DEPLOYMENT.md`: drop the manual bucket step; `CURRENT_STATE.md`: record
   the lifecycle and evidence work.

Ordered so each step is independently verifiable and the riskiest change — the
migration — lands before anything depends on it.

---

## Risks

| Risk | Mitigation |
|---|---|
| The column renames break a consumer not found in the audit | Response field names are unchanged, so the blast radius is server-side only; `grep` for both old names is part of step 5's verification |
| The partial unique index rejects an insert the worker does not expect, failing a check | The upsert path handles the conflict explicitly rather than relying on the error; the concurrency test covers it |
| Signed URLs expire mid-session on a long-lived page | One-hour TTL against a poll interval measured in seconds; a stale image is a reload, not a data loss |
| Auto-resolve fires on a flapping domain, producing resolve/open churn and paired notifications | Real but bounded here, since this spec notifies once per transition and nothing more. Flap damping belongs to sub-project 2's policy layer, which is the right place for it |
| Accepting a defacement resets the baseline against a genuinely defaced page, blinding the detector | Confirmation dialog naming the consequence; owner/admin gated; `resolution='accepted'` leaves an audit trail of who did it and when |

---

## Open questions

None. The four decisions that shaped this spec were settled before drafting:
lifecycle before the rest of the P1 set; automatic resolution for uptime and SSL
with human settlement for defacement; delete the legacy worker; and evidence
persistence belongs here rather than deferred to the UI sub-project.

