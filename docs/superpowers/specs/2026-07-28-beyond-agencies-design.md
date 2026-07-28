# Beyond Agencies — Generic Grouping & Vocabulary Purge

**Created:** 2026-07-28
**Branch:** `feat/ui-redesign` (current) — all uncommitted work is new and in scope
**Status:** Draft, pending user review

---

## Problem

Sentinel is modeled around agencies. The database enforces a two-level hierarchy — a workspace owns
**clients**, and a domain *must* belong to one (`domains.client_id UUID NOT NULL`) — and the frontend
enforces it literally: `Domains.jsx` blocks the Add Domain form until a client exists ("You must add a
client before adding domains").

For the three audiences beyond agencies, that is a dead end:

- **Single businesses / in-house teams** monitoring their own domains must invent a fake client named
  after themselves before they can add a single site.
- **Freelancers / solo devs** with a handful of sites pay a two-step tax for grouping they may not want.
- **Public sector / NGOs / education** monitoring their own web estate think in departments and
  subdomains, not customers.

Separately, migration `003_workspace_pivot.sql` renamed agencies → workspaces *in the database only*.
The rename never propagated upward, so "agency" still lives in the API client, auth context, admin
pages, PDF reports, and — most tellingly — the brand-new landing page. Half-finished renames are how
the old vocabulary keeps leaking into new code.

## Goals

1. Grouping becomes **optional and generically named** — a domain can exist without one.
2. Finish the agencies → workspaces rename across every layer.
3. Landing copy addresses the full audience range instead of naming agencies as *the* customer.

## Non-goals

- **Pricing and plan limits are untouched.** Tiers are already domain-count based
  (`src/config/plans.js`: starter 10 / professional 50 / enterprise 200), which is audience-neutral.
- No workspace "type" switch or per-audience label branching. One vocabulary for everyone.
- No new features (no per-group alerting rules, no nested groups, no group-scoped roles).
- No unrelated refactoring of the redesign work in flight.

## Decisions

| Decision | Choice | Rationale |
|---|---|---|
| Grouping model | Optional generic grouping | Ungrouped domains "just work"; agencies use groups as clients, businesses as departments/environments |
| Entity name | **Groups** | Reads correctly as a client, a department, or an environment. `GROUPS` is non-reserved in Postgres (unlike `GROUP`), so the table needs no quoting — confirm on first `db reset` |
| Rename depth | Full, DB included | A UI-only relabel recreates exactly the code-says-X / product-says-Y drift that the agencies→workspaces migration was meant to end |
| Migration strategy | Edit base schema in place | `supabase/migrations/` is untracked and unshipped; no production data exists. Avoids rename-migration cruft in a schema that hasn't shipped |
| Group deletion | `ON DELETE SET NULL` | See "Group deletion semantics" below — a behavior change, not a rename |

---

## Data model

All changes to `supabase/migrations/00000000000001_base_schema.sql`, edited in place.

### `clients` → `groups`

```sql
-- 3. GROUPS — Optional grouping of monitored domains
--    (clients for agencies, departments/environments for in-house teams)
CREATE TABLE groups (
    id            UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    workspace_id  UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    name          TEXT NOT NULL,
    contact_email TEXT,
    contact_phone TEXT,
    notes         TEXT,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_groups_workspace ON groups (workspace_id);
```

`contact_email` / `contact_phone` / `notes` are kept — meaningful for an agency's client contact,
harmless for a department.

### `domains.client_id` → `domains.group_id`

```sql
group_id  UUID REFERENCES groups(id) ON DELETE SET NULL,
-- was: client_id UUID NOT NULL REFERENCES clients(id) ON DELETE CASCADE
```

- `idx_domains_client` → `idx_domains_group` (on `group_id`)
- `UNIQUE (workspace_id, url)` is unaffected — a URL stays unique per workspace regardless of grouping

### Group deletion semantics (behavior change — flagged)

Today, deleting a client cascade-deletes all its domains, and via `incident_logs.domain_id` their
entire incident history. That is defensible when a client is an end-customer you've stopped serving.
It is destructive when a group is a department: reorganizing your grouping would erase monitoring
data.

`ON DELETE SET NULL` makes deleting a group orphan its domains into Ungrouped, with monitoring
uninterrupted. If cascade-delete is still wanted as a *user choice*, the correct shape is an explicit
"delete group and its domains" option in the UI — not an FK that decides silently. Out of scope here.

### RLS, triggers

- Policies `clients_select_member` / `clients_insert_admin` / `clients_update_admin` /
  `clients_delete_admin` → `groups_*`, in **both** `00000000000001_base_schema.sql` and
  `00000000000004_fix_rls_recursion.sql` (which re-drops and re-creates them against the
  `user_workspace_ids()` / `user_admin_workspace_ids()` helpers).
- `trg_clients_updated_at` → `trg_groups_updated_at`.
- `00000000000003_grants.sql` needs no change — it grants on ALL TABLES plus default privileges.

No other table references clients. `incident_logs`, `invoices`, `invitations`, and `audit_logs` are
workspace-scoped directly.

### Local dev reset

Because the base schema is edited rather than migrated, existing local databases must be reset:
`npx supabase db reset` then re-run `scripts/seed.js`. `scripts/seed.js` needs its `clients` insert
block and the 15 `client_id` domain rows renamed, plus **at least two ungrouped domains** so the
Ungrouped state is visible in dev without hand-editing data.

---

## Backend

### Mechanical renames

| File | Change |
|---|---|
| `src/routes/clients.js` → `src/routes/groups.js` | all `.from('clients')` → `.from('groups')`; response key `clients` → `groups`; comment at `:17` drops "agency" |
| `server.js:65` | `app.use('/api/clients', clientRoutes)` → `app.use('/api/groups', groupRoutes)` |
| `src/routes/domains.js` | join `client:clients ( id, name )` → `group:groups ( id, name )` (list `~:45`, get `~:75`) |
| `src/alerts/pdfReport.js` | `agency` param → `workspace` (12 refs): PDF Title/Author, header text, email greeting, recipient |
| `src/routes/clients.js` comment `:17` | "for the authenticated agency" → "workspace" |

### `POST /api/domains` — group becomes optional

The only non-mechanical backend change. Currently hard-rejects a domain without a client
(`src/routes/domains.js:104-110`):

```js
const { group_id, url } = req.body;

if (!url) {
    return res.status(400).json({ error: 'url is required.' });
}
```

Insert passes `group_id: group_id || null`. Everything else in the handler — subscription gate, domain
limit check, SSRF validation, unique-violation handling — is unchanged.

### `PATCH /api/domains/:id` — allow regrouping

`allowedFields` at `src/routes/domains.js:182` is `['is_active', 'check_interval', 'url']` — the parent
cannot currently be changed at all. Add `group_id`, accepting an explicit `null` to ungroup:

```js
const allowedFields = ['is_active', 'check_interval', 'url', 'group_id'];
```

The existing `req.body[field] !== undefined` guard already distinguishes "absent" from "explicitly
null", so `null` passes through correctly and RLS validates that any non-null `group_id` belongs to a
workspace the caller can write to.

The worker (`processor.js`, `monitor.js`, `scheduler.js`) and alerts are domain- and workspace-scoped
and need no changes.

---

## Frontend

### Grouping UX

**`Domains.jsx`** — delete the blocking guard. Currently `:229` renders "You must add a client before
adding domains" and `:249` disables submit when `clients.length === 0`. Both go. The group Select
becomes optional, defaulting to no group:

```jsx
<Label htmlFor="add-domain-group">Group (optional)</Label>
<Select value={newGroupId} onValueChange={setNewGroupId}>
  <SelectItem value="">No group</SelectItem>
  {groups.map((g) => <SelectItem key={g.id} value={g.id}>{g.name}</SelectItem>)}
</Select>
```

State default is `''`, sent as `group_id: null`. A first-time user adds their first domain in one step.
The `useEffect` that auto-selects `clientsData.clients[0].id` (`:64-66`) is removed — no implicit
grouping.

Table column (`:115-118`): `header: 'Client'` → `'Group'`; cell `{domain.client?.name || 'Unknown'}` →
`{domain.group?.name || '—'}`. "Unknown" implied missing data; "—" reads as deliberately empty.

**`DomainDetail.jsx:202`** — `sub={domain.client?.name ? \`Client: ...\` : undefined}` → same shape with
`group` / `Group:`. Already conditional, so ungrouped domains simply show no subtitle.

**`Clients.jsx` → `Groups.jsx`** — route `/clients` → `/groups` in `App.jsx`; sidebar nav label
"Clients" → "Groups" with icon `FolderTree` instead of `Users` (which now reads as people, given the
Team page). Empty-state copy shifts from client-acquisition framing to:
"Group your domains by client, department, or environment — entirely optional."

### Vocabulary purge

**`frontend/src/lib/api.js`** — two call sites currently point at routes that no longer exist, because
the backend rename already happened:

| Line | Current (broken) | Fix |
|---|---|---|
| `:50` | `updateAgency` → `PATCH /auth/agency` | `updateWorkspace` → `PATCH /auth/workspace` (`src/routes/auth.js:333`) |
| `:123-126` | `admin.agencies` → `/admin/agencies` | `admin.workspaces` → `/admin/workspaces` (`src/routes/admin.js:104-140`) |
| — | `api.clients.*` | `api.groups.*` → `/api/groups` |

This means **Settings save and the entire admin agencies page are almost certainly 404ing today.** The
route tables don't match; this has not been verified by running the app, and should be confirmed during
implementation.

**`AuthContext.jsx`** — `agency` / `setAgency` → `workspace` / `setWorkspace` (8 refs); the
`data.workspace || data.agency` fallback at `:29` and the `data.workspace?.id || data.agency?.id` at
`:112` collapse to the workspace side only.

This file is marked a preserve-verbatim logic boundary by the redesign plan in `CLAUDE.md`, so this is
a **deliberate, scoped exception**: renaming local state and deleting a dead fallback, with no change
in behavior. Recorded here so it is not mistaken for boundary erosion.

Consumers update in lockstep: `Layout.jsx` (8 refs, incl. `WorkspaceSwitcher` prop), `Billing.jsx` (4),
`Settings.jsx` (6, incl. the `api.auth.updateAgency` call and its comment).

**`AdminAgencies.jsx` → `AdminWorkspaces.jsx`** — 34 refs, the largest single file; route and nav entry
in `App.jsx` / `Layout.jsx` follow. `AdminDashboard.jsx`, `AdminDomains.jsx`, `AdminIncidents.jsx` have
2 refs each (labels and headings).

**`Signup.jsx`** — `agencyName` state → `workspaceName` (`:27`, `:46`, `:101-102`); the `:72` headline
"Launch your agency's" rewritten. **`Login.jsx:110`** and **`ForgotPassword.jsx:75`** placeholder
`you@agency.com` → `you@company.com`.

### Landing copy

The current hero excludes three of four audiences by its second word.

| Location | Current | Direction |
|---|---|---|
| `HeroSection.jsx:15-16` | "Your clients' sites, / under constant watch." | Keep the watchfulness, drop the possessive — e.g. "Every site you're / responsible for." |
| `HeroSection.jsx:20-21` | "built for agencies managing dozens of client websites." | Name the range (agencies, in-house teams, institutions) rather than one segment |
| `FeaturesSection.jsx:15` | "before your client does" | "before your users do" |
| `FeaturesSection.jsx:24-25` | "Multi-client management" / "per client across your whole portfolio" | "Flexible grouping" / group by client, department, or environment — or not at all |
| `PricingSection.jsx:27` | "For growing agencies" | Tier-descriptive, audience-neutral |
| `PricingSection.jsx:59` | "as you take on more clients" | "as you add more sites" |
| `FeaturesSection.jsx:39` | "across every domain you manage" | Acceptable as-is — "manage" is audience-neutral |

Exact strings are settled during implementation, in place — copy reads differently on the page than in
a table. The constraint is fixed: no sentence may name a single audience as *the* customer.

`Building2` as the multi-client feature icon should become something grouping-flavored (`FolderTree`)
to match the label change.

---

## Tests

| File | Change |
|---|---|
| `tests/integration/domains.test.js` | `:103`, `:123`, `:135` — `client_id` → `group_id` in mock data and request bodies |
| `tests/integration/domains.test.js` | **New:** `POST /api/domains` with no `group_id` succeeds and stores `group_id: null` |
| `tests/integration/domains.test.js` | **New:** `PATCH /api/domains/:id` with `group_id: null` ungroups an existing domain |
| `tests/security/idor.test.js` | 13 refs — `mockData.clients` → `groups`, `table === 'clients'` → `'groups'`, `/api/clients` → `/api/groups`, fixture ids `cli-a1`/`cli-b1` → `grp-a1`/`grp-b1`; the "client data isolation" describe block becomes "group data isolation" |

Cross-workspace isolation coverage must not shrink: a user in Workspace A still must not see
Workspace B's groups, and must not be able to attach a domain to a group in another workspace.

---

## Verification

1. `npm run lint` and `npm test` — zero failures
2. `cd frontend && npm run build` — zero errors
3. `npx supabase db reset && node scripts/seed.js` — clean apply, seeded data includes ungrouped domains
4. `grep -rin "agenc" src/ frontend/src/ supabase/ scripts/ server.js` → zero matches
5. `grep -rn "client_id\|\.from('clients')\|api\.clients" src/ frontend/src/ tests/` → zero matches
   (the word "client" survives only where it means an HTTP/Supabase client — e.g. `req.userClient`,
   `supabaseAdmin`)
6. Manual: fresh signup → add a domain with **zero** groups existing → succeeds, shows "—" in the Group column
7. Manual: create a group, assign the domain to it, then delete the group → domain survives, returns to Ungrouped, incident history intact
8. Manual: Settings save persists (confirms the `/auth/workspace` fix); admin workspaces page loads
   (confirms the `/admin/workspaces` fix)
9. Manual: landing page contains no audience-exclusive copy

---

## Risks

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Base-schema edit breaks existing local dev DBs | High | Low | Documented reset step; no production data exists |
| `AuthContext.jsx` rename touches a declared logic boundary | Low | Medium | Pure state rename + dead-fallback removal; exception recorded above; auth flows covered by `tests/integration/auth.test.js` |
| Broken `/auth/agency` and `/admin/agencies` calls hide other bugs behind the 404s | Medium | Low | Verification #8 exercises both paths after the fix |
| `ON DELETE SET NULL` is a semantic change reviewers may not expect | Medium | Medium | Called out explicitly as a decision, not folded into the rename |
| Rename collides with the in-flight UI redesign on the same branch | Medium | Medium | Redesign touches styling; this touches data flow and copy. Overlap is confined to `Domains.jsx`, `Clients.jsx`, and the landing sections — all already rebuilt, so the rename lands on finished files |
| Missed reference in a rarely-exercised path (PDF report, WhatsApp alert) | Medium | Low | Verification #4 is a whole-tree grep, not a per-file review |

---

## Out of scope / follow-ups

- Explicit "delete group and its domains" UI action, if cascade-delete is wanted as a user choice
- Group-scoped notification rules or per-group report recipients
- Bulk regrouping (multi-select domains → assign group) — the PATCH endpoint supports it one at a time
- Nested groups / sub-groups
- Revisiting whether `db/` (the older tracked migration set) should be deleted now that
  `supabase/migrations/` is the source of truth
