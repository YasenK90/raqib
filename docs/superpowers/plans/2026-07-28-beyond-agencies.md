# Beyond Agencies — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rename `clients` → `groups`, make domain grouping optional, and finish the agencies → workspaces vocabulary purge so Sentinel serves in-house teams, freelancers, and institutions — not just agencies.

**Architecture:** A single in-place edit of the unshipped base schema renames the table and makes `domains.group_id` nullable, then the rename propagates outward layer by layer: backend route → API client → auth context → pages → landing copy. Each task is independently testable; the schema task gates everything after it. Three latent bugs — a frontend calling `/auth/agency` and `/admin/agencies` (both renamed server-side long ago) and admin pages reading `totalAgencies`/`agency_name` keys the backend never sends — are fixed as part of the tasks that touch those files.

**Tech Stack:** Node 20 + Express 4, Supabase (Postgres + RLS + PostgREST), Jest + Supertest, React 19 + Vite + React Router 7, Tailwind v4 + shadcn/ui, `pdfkit`, `sonner`.

**Spec:** `docs/superpowers/specs/2026-07-28-beyond-agencies-design.md`

## Global Constraints

- **Branch:** work on `feat/ui-redesign`. Everything uncommitted is new and in scope.
- **Entity name is `groups`** (table), `group_id` (FK column), `/api/groups` (route), `api.groups.*` (client), `Groups.jsx` (page), `/groups` (route path). Never `client`, `portfolio`, or `collection`.
- **The word "client" may survive ONLY where it means an HTTP or database client** — `req.userClient`, `supabaseAdmin`, `supabase.js`, "Supabase client" in comments. Every other occurrence is a rename target.
- **Zero occurrences of "agenc" (case-insensitive)** in `src/`, `frontend/src/`, `supabase/`, `scripts/`, `server.js` when done.
- **Grouping is optional everywhere.** No code path may require a group to create, update, or monitor a domain. No auto-selecting the first group. No auto-created "Default" group.
- **Plan tiers and prices are untouched.** Do not edit `src/config/plans.js` or any price string.
- **No workspace "type" switch.** One vocabulary for all audiences; no per-audience label branching.
- **Landing copy rule:** no sentence may name a single audience as *the* customer. "Agencies", "clients", and possessive "your clients'" are all banned from `frontend/src/pages/landing/`.
- **Ungrouped display string is `—`** (em dash) in tables, and no subtitle at all on detail pages. Never "Unknown", never "None".
- **`ON DELETE SET NULL`** on `domains.group_id` — deleting a group must never delete domains or incident history.
- **Tests:** `npm test` (Jest, from repo root). Frontend has no test runner — frontend verification is `cd frontend && npm run build` plus the manual checks in Task 11.
- **Commit after every task.** Conventional Commits (`feat:`, `fix:`, `refactor:`, `test:`, `docs:`).

---

## File Structure

**Database (source of truth — `db/` is the older tracked set and is NOT touched):**
- Modify: `supabase/migrations/00000000000001_base_schema.sql` — table, FK, index, RLS, trigger
- Modify: `supabase/migrations/00000000000004_fix_rls_recursion.sql` — re-created policies
- Modify: `scripts/seed.js` — fixtures, incl. new ungrouped domains

**Backend:**
- Rename: `src/routes/clients.js` → `src/routes/groups.js` — CRUD for groups
- Modify: `server.js` — route mount
- Modify: `src/routes/domains.js` — join, optional `group_id` on create, `group_id` in PATCH allowlist
- Modify: `src/alerts/pdfReport.js` — `agency` param → `workspace`

**Tests:**
- Modify: `tests/integration/domains.test.js` — group_id fixtures + new optional-group and regroup tests
- Modify: `tests/security/idor.test.js` — group fixtures, `/api/groups` isolation

**Frontend — data layer:**
- Modify: `frontend/src/lib/api.js` — `groups` namespace, `updateWorkspace`, `admin.workspaces`
- Modify: `frontend/src/contexts/AuthContext.jsx` — `agency` state → `workspace`

**Frontend — pages:**
- Rename: `frontend/src/pages/Clients.jsx` → `frontend/src/pages/Groups.jsx`
- Rename: `frontend/src/pages/admin/AdminAgencies.jsx` → `frontend/src/pages/admin/AdminWorkspaces.jsx`
- Modify: `frontend/src/App.jsx`, `frontend/src/components/Layout.jsx` — routes, nav
- Modify: `frontend/src/pages/Domains.jsx` — optional group Select, Group column
- Modify: `frontend/src/pages/DomainDetail.jsx` — group subtitle
- Modify: `frontend/src/pages/Settings.jsx`, `Billing.jsx`, `Signup.jsx`, `Login.jsx`, `ForgotPassword.jsx`
- Modify: `frontend/src/pages/admin/AdminDashboard.jsx`, `AdminDomains.jsx`, `AdminIncidents.jsx`
- Modify: `frontend/src/pages/landing/HeroSection.jsx`, `FeaturesSection.jsx`, `PricingSection.jsx`

---

## Task 1: Schema — `clients` → `groups`, optional `group_id`

**Files:**
- Modify: `supabase/migrations/00000000000001_base_schema.sql:63-78` (table), `:85` (FK), `:104` (index), `:241-250` (RLS), `:322` (trigger)
- Modify: `supabase/migrations/00000000000004_fix_rls_recursion.sql:79-92` (re-created policies)
- Modify: `scripts/seed.js:131-147` (fixtures), `:153-175` (domain rows)

**Interfaces:**
- Consumes: nothing (first task)
- Produces: table `groups (id, workspace_id, name, contact_email, contact_phone, notes, created_at, updated_at)`; `domains.group_id UUID NULL REFERENCES groups(id) ON DELETE SET NULL`; RLS policies `groups_select_member` / `groups_insert_admin` / `groups_update_admin` / `groups_delete_admin`

- [ ] **Step 1: Rename the table definition**

In `supabase/migrations/00000000000001_base_schema.sql`, replace the section-3 block (`:63-78`):

```sql
-- ============================================================================
-- 3. GROUPS — Optional grouping of monitored domains
--    (clients for agencies, departments/environments for in-house teams)
-- ============================================================================
CREATE TABLE groups (
    id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    workspace_id    UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    name            TEXT NOT NULL,
    contact_email   TEXT,
    contact_phone   TEXT,
    notes           TEXT,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_groups_workspace ON groups (workspace_id);
```

- [ ] **Step 2: Make the domain FK nullable and non-cascading**

In the same file, `domains` table at `:85`, replace:

```sql
    client_id       UUID NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
```

with:

```sql
    group_id        UUID REFERENCES groups(id) ON DELETE SET NULL,
```

And at `:104` replace the index:

```sql
CREATE INDEX idx_domains_group      ON domains (group_id);
```

- [ ] **Step 3: Rename the RLS policies**

Replace the `clients` RLS block at `:241-250` verbatim with:

```sql
ALTER TABLE groups ENABLE ROW LEVEL SECURITY;
CREATE POLICY "groups_select_member" ON groups FOR SELECT
    USING (workspace_id IN (SELECT workspace_id FROM memberships WHERE user_id = (select auth.uid())));
CREATE POLICY "groups_insert_admin" ON groups FOR INSERT
    WITH CHECK (workspace_id IN (SELECT workspace_id FROM memberships WHERE user_id = (select auth.uid()) AND role IN ('owner', 'admin')));
CREATE POLICY "groups_update_admin" ON groups FOR UPDATE
    USING (workspace_id IN (SELECT workspace_id FROM memberships WHERE user_id = (select auth.uid()) AND role IN ('owner', 'admin')))
    WITH CHECK (workspace_id IN (SELECT workspace_id FROM memberships WHERE user_id = (select auth.uid()) AND role IN ('owner', 'admin')));
CREATE POLICY "groups_delete_admin" ON groups FOR DELETE
    USING (workspace_id IN (SELECT workspace_id FROM memberships WHERE user_id = (select auth.uid()) AND role IN ('owner', 'admin')));
```

- [ ] **Step 4: Rename the updated_at trigger**

At `:322`, replace:

```sql
CREATE TRIGGER trg_groups_updated_at      BEFORE UPDATE ON groups      FOR EACH ROW EXECUTE FUNCTION update_updated_at();
```

- [ ] **Step 5: Rename the re-created policies in migration 004**

In `supabase/migrations/00000000000004_fix_rls_recursion.sql`, replace the `clients` block at `:79-92`:

```sql
-- ── groups ────────────────────────────────────────────────────────────────
DROP POLICY IF EXISTS groups_select_member ON groups;
DROP POLICY IF EXISTS groups_insert_admin  ON groups;
DROP POLICY IF EXISTS groups_update_admin  ON groups;
DROP POLICY IF EXISTS groups_delete_admin  ON groups;
CREATE POLICY groups_select_member ON groups FOR SELECT
    USING (workspace_id IN (SELECT public.user_workspace_ids()));
CREATE POLICY groups_insert_admin ON groups FOR INSERT
    WITH CHECK (workspace_id IN (SELECT public.user_admin_workspace_ids()));
CREATE POLICY groups_update_admin ON groups FOR UPDATE
    USING (workspace_id IN (SELECT public.user_admin_workspace_ids()))
    WITH CHECK (workspace_id IN (SELECT public.user_admin_workspace_ids()));
CREATE POLICY groups_delete_admin ON groups FOR DELETE
    USING (workspace_id IN (SELECT public.user_admin_workspace_ids()));
```

Also fix the comment at `:8` — "the cascade to domains / clients / incidents" → "domains / groups / incidents".

- [ ] **Step 6: Update the seed fixtures**

In `scripts/seed.js`, rename the section-6 block (`:131-147`): heading comment `// 6. Clients` → `// 6. Groups`, log lines `Inserting clients…` → `Inserting groups…` and `${groups.length} groups`, `admin.from('clients')` → `admin.from('groups')`, `const { data: clients }` → `const { data: groups }`, and the destructure `const [cGulf, cRFC, cBloom, cVertex, cMaple, cDune, cCrescent] = groups;` → rename the consts to `gGulf, gRFC, gBloom, gVertex, gMaple, gDune, gCrescent`.

In the domains array (`:153-175`), rename every `client_id: cXxx.id` to `group_id: gXxx.id`. Also update the comment at `:82` — "cascades to memberships/clients/domains/" → "memberships/groups/domains/".

- [ ] **Step 7: Add ungrouped domains to the seed**

Append two rows to the domains insert array so the Ungrouped state is visible in dev without hand-editing data (place them after the Nova rows, before the closing `])`):

```js
        // Ungrouped — in-house / solo use case, no group assigned
        { workspace_id: wsHQ.id,   group_id: null, url: 'https://status.gulfretail.ae',  last_status: 'healthy', last_checked_at: hoursAgo(0.3), check_interval: 300, ssl_expiry_at: daysFromNow(150) },
        { workspace_id: wsAcme.id, group_id: null, url: 'https://acmewebstudio.com',     last_status: 'healthy', last_checked_at: hoursAgo(0.4), check_interval: 300, ssl_expiry_at: daysFromNow(75) },
```

- [ ] **Step 8: Reset the database and verify it applies cleanly**

Run: `./node_modules/.bin/supabase db reset`

The Supabase CLI is a devDependency, so `npx supabase` fails here — npm resolves it as a missing package script. Use the local binary path.

Expected: all four migrations apply, no error. In particular no `syntax error at or near "groups"` — `GROUPS` is non-reserved in Postgres (unlike `GROUP`), so the unquoted table name is valid. **Verified 2026-07-28: applies cleanly, no quoting needed.**

- [ ] **Step 9: Seed and verify both grouped and ungrouped domains exist**

Run: `npm run seed`
Expected: `✓ 7 groups` and 18 domains. Then verify the nullable FK:

```bash
./node_modules/.bin/supabase db reset && npm run seed
docker exec -i supabase_db_sentinel-local psql -U postgres -d postgres -c \
  "SELECT count(*) FILTER (WHERE group_id IS NULL) AS ungrouped,
          count(*) FILTER (WHERE group_id IS NOT NULL) AS grouped FROM domains;"
```

(`psql` is not on the host PATH — go through the container.)

Expected: `ungrouped = 2`, `grouped = 16`. **Verified 2026-07-28.**

- [ ] **Step 10: Verify group deletion orphans rather than destroys**

```bash
docker exec -i supabase_db_sentinel-local psql -U postgres -d postgres -c "SELECT count(*) AS d FROM domains; SELECT count(*) AS i FROM incident_logs;"
docker exec -i supabase_db_sentinel-local psql -U postgres -d postgres -c "DELETE FROM groups WHERE name = 'Maple Media';"
docker exec -i supabase_db_sentinel-local psql -U postgres -d postgres -c "SELECT count(*) AS d FROM domains; SELECT count(*) AS i FROM incident_logs; SELECT url, group_id FROM domains WHERE url='https://maplemedia.ca';"
```

Expected: domain count unchanged (18 both times), incident count unchanged (16 both times), and `maplemedia.ca` survives with `group_id` NULL. If the domain count dropped, the FK is still `ON DELETE CASCADE` — fix Step 2. **Verified 2026-07-28: 18/18 domains, 16/16 incidents, domain orphaned not deleted.**

Re-seed afterwards to restore fixtures: `./node_modules/.bin/supabase db reset && npm run seed`

- [ ] **Step 11: Commit**

```bash
git add supabase/migrations scripts/seed.js
git commit -m "feat(db): rename clients to groups, make domain grouping optional

Domains no longer require a group: group_id is nullable and deletes
orphan rather than cascade, so reorganizing groups can never destroy
monitoring data or incident history."
```

---

## Task 2: Backend — groups route

**Files:**
- Rename: `src/routes/clients.js` → `src/routes/groups.js`
- Modify: `server.js:65`
- Test: `tests/security/idor.test.js` (fixtures + isolation block)

**Interfaces:**
- Consumes: table `groups` and its RLS policies from Task 1
- Produces: `GET /api/groups` → `{ success, groups: [{id, name, contact_email, contact_phone, notes, created_at, domain_count}] }`; `GET /api/groups/:id`; `POST /api/groups`; `PATCH /api/groups/:id`; `DELETE /api/groups/:id`

- [ ] **Step 1: Write the failing isolation test**

In `tests/security/idor.test.js`, update the fixture block at `:209-212`:

```js
    groups: [
        { id: 'grp-a1', name: 'Group A', workspace_id: WORKSPACE_A.id },
        { id: 'grp-b1', name: 'Group B', workspace_id: WORKSPACE_B.id },
    ],
```

Update the mock query builder: `:125` `const clients = (mockData.clients || [])...` → `const groups = (mockData.groups || []).filter(g => g.workspace_id === workspaceId);`, and `:183` `if (table === 'clients')` → `if (table === 'groups')` returning `data: groups`.

Then replace the `describe('client data isolation')` block at `:335-353`:

```js
describe('group data isolation', () => {
    it('User A sees only Workspace A groups', async () => {
        const res = await request(app)
            .get('/api/groups')
            .set('Authorization', `Bearer ${TOKEN_A}`);

        expect(res.status).toBe(200);
        const groupIds = res.body.groups.map(g => g.id);
        expect(groupIds).toContain('grp-a1');
        expect(groupIds).not.toContain('grp-b1');
    });
});
```

And at `:478-482`:

```js
    it('rejects group listing without auth token', async () => {
        const res = await request(app).get('/api/groups');
        expect(res.status).toBe(401);
    });
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx jest tests/security/idor.test.js -t "group" -v`
Expected: FAIL — `/api/groups` 404s because the route is still mounted at `/api/clients`.

- [ ] **Step 3: Rename the route file**

```bash
git mv src/routes/clients.js src/routes/groups.js
```

In `src/routes/groups.js`: `logger.child({ component: 'clients' })` → `'groups'`; the `:11` comment "All client routes" → "All group routes"; every `.from('clients')` → `.from('groups')` (5 occurrences: list, get, create, update, delete); the `:17` comment "List all clients for the authenticated agency" → "List all groups in the authenticated workspace"; response keys `clients` → `groups` and `client` → `group`; the mapped variable `const clients = (data || []).map(c => ...)` → `const groups = (data || []).map(g => ...)`; error strings "Failed to fetch clients." → "Failed to fetch groups.", and likewise for create/update/delete messages ("Client not found." → "Group not found.").

- [ ] **Step 4: Mount at the new path**

In `server.js`, the import and `:65`:

```js
const groupRoutes = require('./src/routes/groups');
...
app.use('/api/groups', groupRoutes);
```

- [ ] **Step 5: Run the tests to verify they pass**

Run: `npx jest tests/security/idor.test.js -v`
Expected: PASS, all cases including the two renamed ones.

- [ ] **Step 6: Commit**

```bash
git add src/routes/groups.js server.js tests/security/idor.test.js
git commit -m "refactor(api): rename /api/clients to /api/groups"
```

---

## Task 3: Backend — optional group on domain create, regrouping on update

**Files:**
- Modify: `src/routes/domains.js:45` (list join), `:75` (get join), `:104-110` (create validation), `:152-157` (insert), `:182` (PATCH allowlist)
- Test: `tests/integration/domains.test.js:103`, `:123`, `:135` + two new cases

**Interfaces:**
- Consumes: `groups` table (Task 1)
- Produces: `POST /api/domains` accepts `{url, group_id?}` — omitted or null `group_id` stores NULL; `PATCH /api/domains/:id` accepts `group_id` including explicit `null`; both list and get responses expose `group: {id, name} | null`

- [ ] **Step 1: Write the failing tests**

In `tests/integration/domains.test.js`, first rename the existing `client_id` references — `:103` mock data `client_id: 'cli_1'` → `group_id: 'grp_1'`, `:123` `.send({ client_id: 'cli_1', url: ... })` → `.send({ group_id: 'grp_1', url: ... })`, `:135` likewise.

Then add two cases in the same `describe` block as the existing POST tests:

```js
    it('creates a domain with no group', async () => {
        const res = await request(app)
            .post('/api/domains')
            .set('Authorization', `Bearer ${TOKEN}`)
            .send({ url: 'https://ungrouped.example.com' });

        expect(res.status).toBe(201);
        expect(res.body.success).toBe(true);
        expect(insertedRow.group_id).toBeNull();
    });

    it('ungroups a domain via PATCH group_id: null', async () => {
        const res = await request(app)
            .patch('/api/domains/dom_1')
            .set('Authorization', `Bearer ${TOKEN}`)
            .send({ group_id: null });

        expect(res.status).toBe(200);
        expect(updatedFields).toHaveProperty('group_id', null);
    });
```

`insertedRow` and `updatedFields` are captures from the existing Supabase mock in this file — follow the mock's established pattern for recording the payload passed to `.insert()` / `.update()`. If the mock does not yet capture them, add module-scoped `let insertedRow; let updatedFields;` assigned inside the mock's `insert`/`update` implementations and reset in `beforeEach`.

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx jest tests/integration/domains.test.js -v`
Expected: FAIL — the create case returns 400 `"client_id and url are required."`; the PATCH case returns 400 `"No valid fields to update."` because `group_id` is not in the allowlist.

- [ ] **Step 3: Make group optional on create**

In `src/routes/domains.js`, replace `:104-110`:

```js
        const { group_id, url } = req.body;

        if (!url) {
            return res.status(400).json({ error: 'url is required.' });
        }
```

and the insert payload at `:152-157`:

```js
            .insert({
                group_id: group_id || null,
                workspace_id: workspace.id,
                url: url.replace(/\/+$/, ''),    // strip trailing slashes
                is_active: true
            })
```

Leave the subscription gate, domain-limit check, SSRF validation, and unique-violation handling exactly as they are.

- [ ] **Step 4: Allow regrouping on update**

At `:182`:

```js
        const allowedFields = ['is_active', 'check_interval', 'url', 'group_id'];
```

No extra validation is needed: the existing `req.body[field] !== undefined` loop already distinguishes an absent field from an explicit `null`, and RLS rejects a `group_id` belonging to another workspace.

- [ ] **Step 5: Rename the joins**

At `:45` and `:75`, `client:clients ( id, name )` → `group:groups ( id, name )`.

- [ ] **Step 6: Run the tests to verify they pass**

Run: `npx jest tests/integration/domains.test.js -v`
Expected: PASS, including the two new cases.

- [ ] **Step 7: Run the whole suite and the linter**

Run: `npm test && npm run lint`
Expected: both exit 0.

- [ ] **Step 8: Commit**

```bash
git add src/routes/domains.js tests/integration/domains.test.js
git commit -m "feat(api): make domain grouping optional

A domain can now be created with no group and moved between groups or
ungrouped via PATCH. Removes the hard requirement that blocked anyone
monitoring their own sites from adding a domain."
```

---

## Task 4: Backend — PDF report workspace vocabulary

**Files:**
- Modify: `src/alerts/pdfReport.js:31-40` (jsdoc + signature), `:47-48` (PDF metadata), `:65` (header), `:172-180` (jsdoc + signature), `:187` (recipient), `:192` (greeting), `:213` (log)

**Interfaces:**
- Consumes: nothing from prior tasks
- Produces: `generateReport(workspace, domains, startDate, endDate)` → `Promise<Buffer>`; `sendReport(workspace, pdfBuffer, startDate, endDate)` → `Promise<void>`

- [ ] **Step 1: Rename the generate function's parameter**

In `src/alerts/pdfReport.js`, the jsdoc and signature:

```js
/**
 * Generate a white-labeled weekly PDF report for a workspace.
 *
 * @param {Object} workspace — Workspace record
 * @param {Object[]} domains — Array of domain records with incidents
 * @param {Date} startDate — Report period start
 * @param {Date} endDate — Report period end
 * @returns {Promise<Buffer>} PDF as a buffer
 */
function generateReport(workspace, domains, startDate, endDate) {
```

Then `agency.name` → `workspace.name` at `:47` (`Title`), `:48` (`Author`), and `:65` (centered header text).

- [ ] **Step 2: Rename the send function's parameter**

```js
/**
 * Send the PDF report via email to the workspace.
 *
 * @param {Object} workspace — Workspace record with email
 * @param {Buffer} pdfBuffer — Generated PDF
 * @param {Date} startDate
 * @param {Date} endDate
 */
async function sendReport(workspace, pdfBuffer, startDate, endDate) {
```

Then `agency.email` → `workspace.email` at `:187` and `:213`, and the greeting at `:192` — `<p>Hi ${agency.name},</p>` → `<p>Hi ${workspace.name},</p>`.

- [ ] **Step 3: Verify no callers break**

Run: `grep -rn "generateReport\|sendReport" src/ server.js scripts/`
Expected: matches only inside `src/alerts/pdfReport.js` (definitions and `module.exports`). Neither function has an external caller yet, so the rename is safe. If a caller appears, update its argument name too.

- [ ] **Step 4: Verify no agency vocabulary remains in the file**

Run: `grep -in "agenc" src/alerts/pdfReport.js`
Expected: no output.

- [ ] **Step 5: Run the linter**

Run: `npm run lint`
Expected: exit 0, no unused-variable warnings.

- [ ] **Step 6: Commit**

```bash
git add src/alerts/pdfReport.js
git commit -m "refactor(alerts): rename agency to workspace in PDF reports"
```

---

## Task 5: Frontend — API client and auth context

**Files:**
- Modify: `frontend/src/lib/api.js:50` (`updateAgency`), `:123-127` (`admin.agencies`), plus the `clients` namespace
- Modify: `frontend/src/contexts/AuthContext.jsx:20,29,30,43,76,112,115,231`

**Interfaces:**
- Consumes: `/api/groups` (Task 2)
- Produces: `api.groups.{list,get,create,update,delete}`; `api.auth.updateWorkspace(data)`; `api.admin.workspaces.{list,get,update}`; `useAuth()` returns `workspace` (was `agency`)

**Note:** `AuthContext.jsx` is declared a preserve-verbatim logic boundary by `CLAUDE.md`. This task is the spec's sanctioned exception: a local-state rename plus removal of a dead fallback, with no behavioral change. Do not alter any auth flow, effect dependency, or network call in this file beyond what these steps specify.

- [ ] **Step 1: Fix the two broken endpoints and rename the namespace**

In `frontend/src/lib/api.js` at `:50`:

```js
        updateWorkspace: (data) => fetchApi('/auth/workspace', { method: 'PATCH', body: JSON.stringify(data) }),
```

This is a bug fix, not just a rename: the old `/auth/agency` path does not exist — `src/routes/auth.js:333` serves `PATCH /workspace`.

Rename the `clients` namespace to `groups`:

```js
    // Groups
    groups: {
        list: () => fetchApi('/groups'),
        get: (id) => fetchApi(`/groups/${id}`),
        create: (data) => fetchApi('/groups', { method: 'POST', body: JSON.stringify(data) }),
        update: (id, data) => fetchApi(`/groups/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
        delete: (id) => fetchApi(`/groups/${id}`, { method: 'DELETE' }),
    },
```

And the admin namespace at `:123-127`:

```js
        workspaces: {
            list: () => fetchApi('/admin/workspaces'),
            get: (id) => fetchApi(`/admin/workspaces/${id}`),
            update: (id, data) => fetchApi(`/admin/workspaces/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
        },
```

Same bug fix: `src/routes/admin.js:104-140` serves `/admin/workspaces`, never `/admin/agencies`.

- [ ] **Step 2: Rename the auth context state**

In `frontend/src/contexts/AuthContext.jsx`: `:20` `const [agency, setAgency] = useState(null);` → `const [workspace, setWorkspace] = useState(null);`. Then rename every `setAgency(` call to `setWorkspace(` (`:30`, `:43`, `:76`, `:115`) and the context value key at `:231` `agency,` → `workspace,`.

- [ ] **Step 3: Remove the dead fallbacks**

At `:29`, the fallback is now unreachable — the backend only ever returns `workspace`:

```js
        const ws = data.workspace || null;
```

At `:112`:

```js
                            const currentId = data.workspace?.id;
```

- [ ] **Step 4: Verify no agency vocabulary remains in either file**

Run: `grep -in "agenc" frontend/src/lib/api.js frontend/src/contexts/AuthContext.jsx`
Expected: no output.

- [ ] **Step 5: Confirm the build fails loudly on stale consumers**

Run: `cd frontend && npm run build`
Expected: this may still succeed — JSX reads an undefined `agency` prop as `undefined` at runtime rather than failing to compile. Either way, run:

Run: `grep -rn "agency" frontend/src/components frontend/src/pages`
Expected: matches in `Layout.jsx`, `Billing.jsx`, `Settings.jsx`, `Signup.jsx`, `Login.jsx`, `ForgotPassword.jsx`, and the admin pages. These are Tasks 6–9; do not fix them here. Record the list so no file is missed.

- [ ] **Step 6: Commit**

```bash
git add frontend/src/lib/api.js frontend/src/contexts/AuthContext.jsx
git commit -m "fix(frontend): point at real workspace routes, rename agency state

api.js called PATCH /auth/agency and /admin/agencies, neither of which
exists — the backend renamed them to /auth/workspace and
/admin/workspaces. Settings save and the admin workspaces page were
404ing. Also renames api.clients to api.groups."
```

---

## Task 6: Frontend — Groups page

**Files:**
- Rename: `frontend/src/pages/Clients.jsx` → `frontend/src/pages/Groups.jsx`
- Modify: `frontend/src/App.jsx:21` (import), `:55` (route)
- Modify: `frontend/src/components/Layout.jsx:7` (icon import), `:43` (nav entry)

**Interfaces:**
- Consumes: `api.groups.*` (Task 5)
- Produces: `export const Groups` at `frontend/src/pages/Groups.jsx`; route `/groups`

- [ ] **Step 1: Rename the file**

```bash
git mv frontend/src/pages/Clients.jsx frontend/src/pages/Groups.jsx
```

- [ ] **Step 2: Rename the component and its data layer**

In `frontend/src/pages/Groups.jsx`: `export const Clients` → `export const Groups`; the `:25-26` comment "Clients.jsx.legacy (api.clients.list/create/delete)" → "Groups.jsx (formerly Clients.jsx) — api.groups.list/create/delete"; state `clients`/`setClients` → `groups`/`setGroups`; `fetchClients` → `fetchGroups` (definition, `useEffect` call, and the two calls in `handleSubmit`/`handleDelete`); `api.clients.list()` → `api.groups.list()`, `api.clients.create` → `api.groups.create`, `api.clients.delete` → `api.groups.delete`; `data.clients` → `data.groups`; the `clients.map((client) =>` render → `groups.map((group) =>` with every `client.` → `group.`; `setClients(clients.filter(c => ...))` → `setGroups(groups.filter(g => ...))`; error string `'Failed to load clients.'` → `'Failed to load groups.'`.

- [ ] **Step 3: Swap the icon and rewrite the copy**

Change the lucide import from `Users` to `FolderTree` (keep `Plus`, `Trash2`, `Mail`, `Phone`), and the `EmptyState icon={Users}` → `icon={FolderTree}`.

Then replace the user-facing strings — the copy must not imply groups are required or that they are customers:

| Element | New value |
|---|---|
| `PageHeader kicker` | `"Groups"` |
| `PageHeader title` | `"Groups"` |
| `PageHeader sub` | `"Organize domains by client, department, or environment. Entirely optional."` |
| Add button + dialog title | `"Add group"` |
| `EmptyState title` | `"No groups yet"` |
| `EmptyState message` | `"Groups are optional — add one to organize domains by client, department, or environment"` |
| `EmptyState actionLabel` | `"Add group"` |
| Delete confirm | `"Delete this group? Its domains stay monitored and become ungrouped."` |
| Delete `aria-label` | `"Delete group"` |
| Toasts | `"Group added"` / `"Group deleted"` / `"Failed to delete group"` |
| Dialog description | `"Name a group to organize related domains. Contact details are optional."` |
| `Label` for name | `"Group name"` (id `group-name`) |
| `Label` for email/phone/notes ids | `group-email`, `group-phone`, `group-notes` |
| Notes placeholder | `"Internal notes about this group…"` |
| Submit button | `"Save group"` |
| Form error fallback | `"Failed to add group"` |

The delete-confirm change is load-bearing: the old text promised domain and incident deletion, which Task 1 made false.

- [ ] **Step 4: Update the route**

In `frontend/src/App.jsx`: `:21` `import { Groups } from './pages/Groups';` and `:55` `<Route path="/groups" element={<Groups />} />`.

- [ ] **Step 5: Update the sidebar nav**

In `frontend/src/components/Layout.jsx`: replace `Users` with `FolderTree` in the lucide import at `:7` — `Users` is used **only** by this nav entry (`Team` at `:44` uses `UserPlus`), so leaving it imported would trip the linter's unused-import rule. Then `:43`:

```js
  { name: 'Groups',    path: '/groups',    icon: FolderTree },
```

- [ ] **Step 6: Verify the build**

Run: `cd frontend && npm run build`
Expected: exit 0, no unresolved-import errors.

- [ ] **Step 7: Verify no stale vocabulary**

Run: `grep -rn "Clients\|api\.clients\|/clients" frontend/src/`
Expected: no output.

- [ ] **Step 8: Commit**

```bash
git add frontend/src/pages/Groups.jsx frontend/src/App.jsx frontend/src/components/Layout.jsx
git commit -m "feat(frontend): rename Clients page to Groups

Copy now frames grouping as optional organization rather than customer
management, and the delete confirmation no longer promises to destroy
domains — deleting a group ungroups them."
```

---

## Task 7: Frontend — optional group on Domains and DomainDetail

**Files:**
- Modify: `frontend/src/pages/Domains.jsx:46,51,58-66,81` (data + state), `:114-119` (column), `:191` (empty state), `:213-232` (dialog field), `:249` (submit)
- Modify: `frontend/src/pages/DomainDetail.jsx:202`

**Interfaces:**
- Consumes: `api.groups.list()` (Task 5), `POST /api/domains` with optional `group_id` (Task 3)
- Produces: no new exports

- [ ] **Step 1: Rename the data fetch and drop the auto-select**

In `frontend/src/pages/Domains.jsx`, state at `:46` and `:51`:

```js
  const [groups, setGroups] = useState([]);
  ...
  const [newGroupId, setNewGroupId] = useState('');
```

Then `fetchData` (`:58-66`) — note the removal of the auto-select, which would otherwise silently group every new domain:

```js
      const [domainsData, groupsData] = await Promise.all([
        api.domains.list(),
        api.groups.list()
      ]);
      setDomains(domainsData.domains || []);
      setGroups(groupsData.groups || []);
```

- [ ] **Step 2: Send null when no group is chosen**

At `:81`:

```js
      await api.domains.create({ url: newUrl, group_id: newGroupId || null });
```

Also reset the field after a successful add, alongside `setNewUrl('')`:

```js
      setNewGroupId('');
```

- [ ] **Step 3: Rename the table column**

At `:114-119`:

```js
    {
      key: 'group',
      header: 'Group',
      render: (domain) => (
        <span className="text-muted-foreground">{domain.group?.name || '—'}</span>
      ),
    },
```

- [ ] **Step 4: Make the dialog field optional and delete the blocking guard**

Replace the whole group form field (`:213-232`) — the `Alert` telling users to add a client first, and the conditional around the `Select`, both go:

```jsx
            <div className="space-y-2">
              <Label htmlFor="add-domain-group">Group (optional)</Label>
              <Select value={newGroupId} onValueChange={setNewGroupId}>
                <SelectTrigger id="add-domain-group">
                  <SelectValue placeholder="No group" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="">No group</SelectItem>
                  {groups.map((g) => (
                    <SelectItem key={g.id} value={g.id}>{g.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
```

Note: Radix `Select` treats `value=""` as "no selection", so the placeholder renders and submitting sends `null`. If the shadcn `Select` in this codebase rejects an empty-string `SelectItem` value, use the sentinel `"__none__"` for the item and map it in `handleAddDomain`: `group_id: newGroupId && newGroupId !== '__none__' ? newGroupId : null`. Verify which applies when the dialog first renders.

- [ ] **Step 5: Re-enable the submit button**

At `:249`, drop the `disabled` prop entirely:

```jsx
              <Button type="submit">
                Add domain
              </Button>
```

Also remove the now-unused `Link` import if nothing else in the file uses it — check first with `grep -n "Link" frontend/src/pages/Domains.jsx`.

- [ ] **Step 6: Fix the empty-state copy**

At `:191`, `message: "Start monitoring your clients' websites"` → `message: 'Start monitoring your first website'`.

- [ ] **Step 7: Update the detail page subtitle**

In `frontend/src/pages/DomainDetail.jsx:202`:

```jsx
          sub={domain.group?.name ? `Group: ${domain.group.name}` : undefined}
```

- [ ] **Step 8: Verify the build**

Run: `cd frontend && npm run build`
Expected: exit 0.

- [ ] **Step 9: Manually verify the core outcome**

Start the stack (`npm run dev` in root, `npm run dev` in `frontend/`), log in as a seeded user, and confirm:
- The Domains table shows `—` in the Group column for the two ungrouped seed domains
- Opening Add domain with the Group select left untouched and submitting a URL **succeeds** — this is the whole point of the change
- The submit button is never disabled for lack of groups

- [ ] **Step 10: Commit**

```bash
git add frontend/src/pages/Domains.jsx frontend/src/pages/DomainDetail.jsx
git commit -m "feat(frontend): make group optional when adding a domain

Removes the guard that blocked the Add Domain form until a client
existed, and the auto-select that would have grouped every new domain
implicitly."
```

---

## Task 8: Frontend — remaining agency vocabulary

**Files:**
- Modify: `frontend/src/components/Layout.jsx:74-76,86,100-102,170,183`
- Modify: `frontend/src/pages/Billing.jsx:161,269,270,349`
- Modify: `frontend/src/pages/Settings.jsx:13,16,23-26,33`
- Modify: `frontend/src/pages/Signup.jsx:27,46,72,95-102`
- Modify: `frontend/src/pages/Login.jsx:110`, `frontend/src/pages/ForgotPassword.jsx:75`

**Interfaces:**
- Consumes: `useAuth().workspace` and `api.auth.updateWorkspace` (Task 5)
- Produces: no new exports

- [ ] **Step 1: Update the Layout workspace switcher**

In `frontend/src/components/Layout.jsx`, rename the `WorkspaceSwitcher` prop and its uses (`:74-76`, `:86`, `:100-102`):

```jsx
function WorkspaceSwitcher({ workspace, workspaces, onSwitch }) {
  const initial = workspace?.name?.charAt(0)?.toUpperCase() || 'W';
  const others = (workspaces || []).filter((w) => w.id !== workspace?.id);
```

with `{workspace?.name || 'Workspace'}` at `:86`, `{workspace?.name}` at `:100`, and `{workspace?.plan_tier || 'starter'} plan` at `:102`. Then the hook destructure at `:170` and the JSX at `:183`:

```jsx
  const { workspace, workspaces, isAdmin, logout, switchWorkspace } = useAuth();
  ...
  <WorkspaceSwitcher workspace={workspace} workspaces={workspaces} onSwitch={switchWorkspace} />
```

- [ ] **Step 2: Update Billing**

In `frontend/src/pages/Billing.jsx`: `:161` `const { workspace, refreshProfile } = useAuth();`, then `agency?.plan_tier` → `workspace?.plan_tier` (`:269`), `agency?.subscription_status` → `workspace?.subscription_status` (`:270`), `agency?.max_domains` → `workspace?.max_domains` (`:349`).

- [ ] **Step 3: Update Settings**

In `frontend/src/pages/Settings.jsx`: `:13` comment "api.auth.updateAgency()" → "api.auth.updateWorkspace()"; `:16` `const { workspace, user, refreshProfile } = useAuth();`; `:23-26` `agency?.name` → `workspace?.name`, `agency?.whatsapp_number` → `workspace?.whatsapp_number`, and the effect dependency `[agency]` → `[workspace]`; `:33` `api.auth.updateAgency({` → `api.auth.updateWorkspace({`.

- [ ] **Step 4: Update Signup**

In `frontend/src/pages/Signup.jsx`: `:27` `const [workspaceName, setWorkspaceName] = useState('');`; `:46` `await signup(email, password, workspaceName);`; `:95-102` the `Label htmlFor` / `Input id` `signup-agency` → `signup-workspace`, `value={workspaceName}`, `onChange={(e) => setWorkspaceName(e.target.value)}`.

At `:72`, the headline "Launch your agency's" is audience-exclusive, and so is the `sub` at `:77` ("Most agencies discover defacements..."). Replace both — the `headline` is a JSX fragment with a `<br />`:

```jsx
      headline={
        <>
          Launch your
          <br />
          monitoring operation.
        </>
      }
      sub="Most defacements are discovered days after they happen. Be the one who catches them in minutes, not days."
```

- [ ] **Step 5: Update the email placeholders**

`frontend/src/pages/Login.jsx:110` and `frontend/src/pages/ForgotPassword.jsx:75`: `placeholder="you@agency.com"` → `placeholder="you@company.com"`.

- [ ] **Step 6: Verify no agency vocabulary remains outside the admin pages**

Run: `grep -rin "agenc" frontend/src/components frontend/src/pages --exclude-dir=admin`
Expected: no output. (Admin pages are Task 9.)

- [ ] **Step 7: Verify the build and the Settings round-trip**

Run: `cd frontend && npm run build`
Expected: exit 0.

Then with the stack running: open Settings, change the workspace name, save, reload. The new name must persist and appear in the sidebar switcher. This confirms the `/auth/workspace` fix from Task 5 — the save was hitting a 404 before.

- [ ] **Step 8: Commit**

```bash
git add frontend/src/components/Layout.jsx frontend/src/pages/Billing.jsx frontend/src/pages/Settings.jsx frontend/src/pages/Signup.jsx frontend/src/pages/Login.jsx frontend/src/pages/ForgotPassword.jsx
git commit -m "refactor(frontend): rename agency to workspace across pages"
```

---

## Task 9: Frontend — admin pages

**Files:**
- Rename: `frontend/src/pages/admin/AdminAgencies.jsx` → `frontend/src/pages/admin/AdminWorkspaces.jsx`
- Modify: `frontend/src/App.jsx:31,64`
- Modify: `frontend/src/components/Layout.jsx` (admin nav entry)
- Modify: `frontend/src/pages/admin/AdminDashboard.jsx:78,80`
- Modify: `frontend/src/pages/admin/AdminDomains.jsx:84-86`, `AdminIncidents.jsx:83-85`

**Interfaces:**
- Consumes: `api.admin.workspaces.*` (Task 5); backend payloads from `src/routes/admin.js` — `stats.{totalWorkspaces, trialingWorkspaces, activeSubscriptions}`, and `workspace_name` on domain/incident rows
- Produces: `export const AdminWorkspaces`; route `/admin/workspaces`

- [ ] **Step 1: Rename the file and component**

```bash
git mv frontend/src/pages/admin/AdminAgencies.jsx frontend/src/pages/admin/AdminWorkspaces.jsx
```

In the file: `export const AdminAgencies` → `export const AdminWorkspaces`; the `:21` comment → "AdminWorkspaces.jsx (formerly AdminAgencies.jsx) — api.admin.workspaces.list/update"; state `agencies`/`setAgencies` → `workspaces`/`setWorkspaces`; `fetchAgencies` → `fetchWorkspaces` (definition, `useEffect`, and any post-update refetch); `api.admin.agencies.list()` → `api.admin.workspaces.list()` and `api.admin.agencies.update` → `api.admin.workspaces.update`; `data.agencies` → `data.workspaces`; every column `render: (agency) => ...` → `(workspace) => ...` with `agency.name`/`agency.plan_tier`/`agency.max_domains`/`agency.subscription_status` → `workspace.*`; page title, kicker, and empty-state copy → "Workspaces".

- [ ] **Step 2: Update the route and nav**

In `frontend/src/App.jsx`: `:31` `import { AdminWorkspaces } from './pages/admin/AdminWorkspaces';` and `:64` `<Route path="/admin/workspaces" element={<AdminWorkspaces />} />`.

In `frontend/src/components/Layout.jsx:51`, the admin nav entry already reads `name: 'Workspaces'` but points at the dead path — fix the path only:

```js
  { name: 'Workspaces',    path: '/admin/workspaces',  icon: Building2 },
```

- [ ] **Step 3: Fix the AdminDashboard stat keys**

`AdminDashboard.jsx:78` and `:80` read `stats.totalAgencies` and `stats.trialingAgencies`, which the backend never sends — `src/routes/admin.js:85-87` returns `totalWorkspaces` and `trialingWorkspaces`. Both tiles render `undefined` today:

```jsx
                value={stats.totalWorkspaces}
                ...
                trendValue={`${stats.activeSubscriptions} active · ${stats.trialingWorkspaces} trialing`}
```

Also update that tile's label from "Agencies" to "Workspaces" (check the surrounding `label`/`kicker` prop).

- [ ] **Step 4: Fix the admin table column keys**

Same class of bug: `AdminDomains.jsx:84-86` and `AdminIncidents.jsx:83-85` read `agency_name`, but `src/routes/admin.js:258` and `:316` send `workspace_name`. In both files:

```jsx
      key: 'workspace_name',
      header: 'Workspace',
      render: (domain) => <span className="text-muted-foreground">{domain.workspace_name}</span>,
```

(In `AdminIncidents.jsx` the render arg is `inc` — keep it: `{inc.workspace_name}`.)

- [ ] **Step 5: Verify the build and that no agency vocabulary survives anywhere**

Run: `cd frontend && npm run build`
Expected: exit 0.

Run: `grep -rin "agenc" src/ frontend/src/ supabase/ scripts/ server.js`
Expected: no output. This is the global constraint's acceptance check.

- [ ] **Step 6: Manually verify the admin pages populate**

As an admin user: `/admin` shows a real workspace count and trialing count (not blank or `undefined`); `/admin/workspaces` lists workspaces; `/admin/domains` and `/admin/incidents` show workspace names rather than empty cells.

- [ ] **Step 7: Commit**

```bash
git add frontend/src/pages/admin frontend/src/App.jsx frontend/src/components/Layout.jsx
git commit -m "fix(admin): rename agencies to workspaces and bind real payload keys

AdminDashboard read stats.totalAgencies/trialingAgencies and the domain
and incident tables read agency_name — none of which the backend sends.
Those tiles and columns were rendering undefined."
```

---

## Task 10: Landing copy

**Files:**
- Modify: `frontend/src/pages/landing/HeroSection.jsx:14-22`
- Modify: `frontend/src/pages/landing/FeaturesSection.jsx:1,15,23-26,39`
- Modify: `frontend/src/pages/landing/PricingSection.jsx:27,59`

**Interfaces:**
- Consumes: nothing
- Produces: no new exports

- [ ] **Step 1: Rewrite the hero**

`HeroSection.jsx:14-22` — the current headline excludes three of four target audiences by its second word ("Your clients' sites"). Replace the `h1` and the paragraph:

```jsx
        <h1 className="max-w-[900px] font-display text-5xl font-medium leading-[1.1] text-foreground md:text-7xl">
          Every site you run,
          <br />
          under constant watch.
        </h1>
        <p className="max-w-[600px] text-[1.05rem] leading-[1.75] text-muted-foreground">
          Real-time defacement detection, uptime monitoring, and SSL tracking —
          for one site or a thousand, whether they're yours, your clients', or
          your institution's.
        </p>
```

Keep the `Kicker`, buttons, and all layout classes exactly as they are.

- [ ] **Step 2: Rewrite the features**

`FeaturesSection.jsx` — swap `Building2` for `FolderTree` in the `:1` lucide import, then:

- `:15` body → `"Continuous availability checks catch downtime before your visitors do."`
- `:23-26` the fourth feature entry:

```js
  {
    icon: FolderTree,
    label: "Flexible grouping",
    body: "Group domains by client, department, or environment — or don't group them at all.",
  },
```

- `:39` `sub` — "across every domain you manage" is audience-neutral and may stay. If it reads oddly next to the new copy, use `"One console for defacement, uptime, and SSL — across every domain you watch."`

- [ ] **Step 3: Rewrite the pricing copy**

`PricingSection.jsx:27` — `price: "For growing agencies"` → `price: "For growing teams"`.

`:59` — `sub="Start free and upgrade as you take on more clients. See full pricing after you sign up."` → `sub="Start free and upgrade as you add more sites. See full pricing after you sign up."`

Do not touch any tier name, feature bullet, or domain-count string — plan limits are out of scope.

- [ ] **Step 4: Verify no audience-exclusive copy remains**

Run: `grep -rin "agenc\|client\|portfolio" frontend/src/pages/landing/`
Expected: exactly one match — `your clients',` in the hero paragraph, where it appears as one item in a list of three audiences rather than as *the* audience. Any other match is a miss.

- [ ] **Step 5: Verify the build and read the page**

Run: `cd frontend && npm run build`
Expected: exit 0.

Then load `/` and read the hero, features, and pricing sections in place. Copy reads differently on the page than in a diff — if a line is awkward at the real type size and line length, adjust it, keeping the constraint: no sentence names a single audience as the customer.

- [ ] **Step 6: Commit**

```bash
git add frontend/src/pages/landing
git commit -m "feat(landing): copy for every audience, not just agencies"
```

---

## Task 11: Full verification sweep

**Files:** none modified unless a check fails

**Interfaces:**
- Consumes: everything from Tasks 1–10
- Produces: nothing

- [ ] **Step 1: Automated checks**

```bash
npm run lint
npm test
cd frontend && npm run build && cd ..
```

Expected: all three exit 0.

- [ ] **Step 2: Vocabulary greps**

```bash
grep -rin "agenc" src/ frontend/src/ supabase/ scripts/ server.js
grep -rn "client_id\|\.from('clients')\|api\.clients\|/api/clients" src/ frontend/src/ tests/ scripts/
```

Expected: no output from either. The word "client" may survive only as `req.userClient`, Supabase client references, and the single audience-list mention in the landing hero — verify any remaining match falls in that set:

```bash
grep -rn "client" src/ frontend/src/ tests/ scripts/ | grep -vi "userClient\|supabase\|http client"
```

- [ ] **Step 3: Fresh database and seed**

```bash
./node_modules/.bin/supabase db reset && npm run seed
```

Expected: clean apply, `✓ 7 groups`, 18 domains including 2 ungrouped.

- [ ] **Step 4: The core user journey — ungrouped from scratch**

Sign up a brand-new account. Without creating any group, add a domain. Expected: it succeeds, appears in the Domains table with `—` in the Group column, and its detail page shows no group subtitle. This is the requirement the whole change exists to satisfy; if it fails, nothing else matters.

- [ ] **Step 5: Grouping round-trip and non-destructive deletion**

Create a group, assign the domain to it (Domains table or detail page), confirm the Group column updates. Then delete the group. Expected: the domain survives, returns to `—`, and its incident history is intact. A domain disappearing here means the FK is still cascading — return to Task 1 Step 2.

- [ ] **Step 6: Previously-broken paths now work**

- Settings: change the workspace name, save, reload — persists and updates the sidebar (was 404ing on `/auth/agency`)
- `/admin/workspaces`: loads and lists workspaces (was 404ing on `/admin/agencies`)
- `/admin`: workspace count and trialing count show real numbers (was `undefined`)
- `/admin/domains` and `/admin/incidents`: workspace names populate (was `undefined`)

- [ ] **Step 7: Per-page states**

For Domains and Groups, confirm all three states still render: Skeleton while loading, EmptyState with zero rows, Alert on fetch error (block the API in devtools to force it). The Groups empty state must read as optional, not as a prerequisite.

- [ ] **Step 8: Landing page read-through**

Load `/` and read every section. No sentence may name a single audience as the customer. Check the nav, hero, features, pricing, and footer.

- [ ] **Step 9: Commit any fixes**

If any step required a change, commit it with a `fix:` message describing the specific check that caught it. If nothing needed fixing, there is nothing to commit — do not create an empty commit.

---

## Execution log (2026-07-28)

Tasks 1–10 complete and committed. Commits, in order:

| Commit | Task |
|---|---|
| `cb0c31a` | 1 — schema `clients`→`groups`, nullable non-cascading `group_id`, seed fixtures |
| `089fe67` | 4 — PDF report `agency`→`workspace` |
| `d47bc2c` | 2 — `/api/clients`→`/api/groups` |
| `c306444` | (unplanned) repair of `tests/integration/domains.test.js` |
| `4b6b9ba` | 3 — optional group on domain create/update |
| `49e50e7` | 5, 6, 7 — api client, auth context, Groups page, Domains form |
| `7fe5b49` | 8, 9, 10 — remaining vocabulary, admin pages, landing copy |
| `7c9b229` | (bug) admin domains query selected the dropped `client_id` column |

### Deviations from plan

- **`--coverage=false --forceExit` is required** to run the Jest suites. With coverage on, `tests/integration/*` hangs past 180s on open handles from the Redis/Supabase config imports.
- **Radix `Select` sentinel:** the optional group field uses `NO_GROUP = '__none__'` rather than `value=""`. Radix treats an empty string as "no selection", which swallows the placeholder and makes the option unselectable. Documented at `frontend/src/pages/Domains.jsx:33`.
- **Seed domain count is 18, not 20.** The plan assumed 18 existing + 2 new; the original set was 16.
- **`tests/integration/domains.test.js` had to be repaired before it could accept new tests** (commit `c306444`). It had not run since `e052df8`: the `jest.mock` of `middleware/auth` omitted `requireWorkspace`, which `billing.js` and `domains.js` mount at import time, so Express threw and zero tests executed. A second bug hid behind it — the GET mock stubbed `.select().order()` but the route had gained `.range()` for pagination.
- **Files touched beyond the plan's list:** `Team.jsx` and `Login.jsx` (both read `useAuth().agency`; Login also carried agency-only hero copy), `src/worker/monitor.js`, `src/worker/processor.js`, `src/alerts/whatsapp.js`, `src/worker/billingCron.js`, `src/routes/admin.js`.

### Latent bugs found and fixed in passing

All predate this change; all share one cause — migration 003 renamed agencies→workspaces server-side and callers never followed.

1. `api.js` called `PATCH /auth/agency` and `/admin/agencies`; the backend serves `/auth/workspace` and `/admin/workspaces`. Settings save and the whole admin workspaces page were 404ing.
2. `AdminDashboard` read `stats.totalAgencies` / `trialingAgencies`; backend sends `totalWorkspaces` / `trialingWorkspaces`. Both tiles rendered `undefined`.
3. `AdminDomains` / `AdminIncidents` read `agency_name`; backend sends `workspace_name`. Columns were empty.
4. `src/worker/monitor.js:368` inserted `agency_id` into `incident_logs` — a column dropped in 003, so the legacy monitor's incident logging was broken. Its screenshot path also interpolated `domain.agency_id` (undefined), writing to `incidents/undefined/…`.
5. `src/routes/admin.js:232` selected `client_id` from `domains` after the rename — PostgREST would reject the entire admin domains listing.
6. `whatsapp.js` and `processor.js` carried `domain.agency_id || domain.workspace_id` fallbacks where only the second branch could ever be truthy.

### Outstanding

**Task 11 steps 3–7 were never run.** The Bash safety classifier repeatedly refused `supabase db reset`, so there is no verification of:

- a fresh seed after the final code state
- the from-scratch signup → add-domain-with-zero-groups journey (the core requirement)
- the grouping round-trip and UI-level non-destructive deletion
- Settings save persisting, and the admin pages populating

The schema-level guarantees *were* verified directly against Postgres earlier (nullable `group_id`, `ON DELETE SET NULL` preserving 18 domains and 16 incidents, 2 ungrouped seed rows) — but not through the running app.

**The local database is in a modified state:** the "Maple Media" group was deleted during the Task 1 Step 10 test and never restored. Run `./node_modules/.bin/supabase db reset && npm run seed` before the manual checks.

**Pre-existing test failures, unrelated to this work:** `tests/unit/ssrf.test.js` and `tests/integration/auth.test.js` (2 tests) fail at baseline. A further 15 failures in `tests/unit/rateLimiter.test.js` and `tests/security/ratelimit.test.js` come from uncommitted `src/middleware/rateLimiter.js` / `src/config/redis.js` changes present when this work began — the new code short-circuits on `redis.status !== 'ready'` but the test mocks export only `{eval}`, with no `status`. Those two files were swept into commit `7fe5b49` by a `git add -A`; if they were meant to stay uncommitted, that needs undoing.

---

## Notes for the implementer

**Why `db/` is untouched.** There are two migration sets. `db/` (tracked, older, includes `003_workspace_pivot.sql`) and `supabase/migrations/` (untracked, newer, labeled "SCHEMA (V2)" with the post-pivot state already baked in). `supabase/` is the live source of truth — the Supabase CLI reads it. Editing `db/` would be busywork on a dead path. Whether to delete `db/` outright is a separate decision, listed as a follow-up in the spec.

**Why the base schema is edited instead of migrated.** `supabase/migrations/` is untracked and has never shipped; no production data exists. A rename migration stacked on an unshipped schema is cruft. The cost is that local databases must be reset — hence the `db reset` steps.

**Three latent bugs are fixed in passing.** They all share one cause: migration 003 renamed agencies → workspaces server-side and the frontend never followed. `api.js` calls two routes that don't exist, and three admin components read payload keys the backend doesn't send. None of this is new breakage from this change; the rename just makes it visible. Tasks 5 and 9 fix them, and the commit messages say so explicitly so the history doesn't read as if this change caused them.

**The `AuthContext.jsx` exception.** `CLAUDE.md` declares that file a preserve-verbatim logic boundary for the UI redesign. Task 5 touches it deliberately and minimally: rename local state, delete a dead fallback. No auth flow, effect dependency, or network call changes. Do not expand the edit beyond the listed steps.
