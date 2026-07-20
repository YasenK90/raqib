# Implementation Plan: Sentinel UI/UX Redesign

**Source spec:** `.omc/specs/deep-interview-ui-redesign.md`
**Created:** 2026-04-16
**Status:** Architect-reviewed (pending Critic consensus)

---

## RALPLAN-DR Summary

### Principles
1. **Zero legacy carry-over** — every visual element (CSS, components, inline styles) is replaced; no gradual migration or hybrid state
2. **Logic boundary is sacred** — AuthContext, api.js, supabase.js, and routing logic are never modified; only their consumers (JSX imports, component wiring) change
3. **Foundation-first** — theme tokens and Layout must be stable before any page work begins, since every page depends on them
4. **Composition over custom** — prefer shadcn/ui primitives and Radix headless components over building custom; only create custom composites when shadcn has no equivalent
5. **Data density with clarity** — the UI must handle complex tables, feeds, and charts without visual clutter, using elevation layers and whitespace rather than heavy decoration

### Decision Drivers
1. **Execution speed** — 17+ pages to rebuild; parallelization strategy directly impacts delivery time
2. **Visual consistency** — all pages must feel like one design system, not 17 independent designs
3. **Risk of regression** — preserving all business logic wiring (API calls, state reads, form submissions) while replacing every UI element

### Viable Options

#### Option A: Sequential Rebuild
- Build foundation → auth pages → core pages → admin pages → Dashboard (last)
- Each page builds on patterns established in previous pages
- **Pros:** Maximum consistency; patterns are proven before reuse; easier to review
- **Cons:** Slowest path; can't leverage parallel agent execution; Dashboard (the highest-value change) is delivered last

#### Option B: Foundation + Parallel Batches (Recommended)
- Build foundation (theme + Layout) sequentially as a critical path
- Then rebuild pages in 4 parallel batches: (1) Auth pages, (2) Dashboard + charts, (3) Core CRUD pages, (4) Admin pages
- Each batch receives a shared component reference (which shadcn components to use, naming conventions, data-fetching patterns)
- **Pros:** 3-4x faster; pages are genuinely independent (each imports from shadcn/ui + AuthContext + api.js, no inter-page dependencies); matches autopilot's parallel execution model
- **Cons:** Risk of slight style drift between batches (mitigated by the shared theme + shadcn consistency); harder to review all at once

#### Option C: Incremental Migration (Invalidated)
- Keep old CSS alongside new, migrate page by page with feature flags
- **Invalidation rationale:** User explicitly required "zero legacy carry-over for the visual layer" — maintaining two styling systems simultaneously contradicts this requirement and adds complexity for no benefit since the entire UI is being replaced anyway

### Recommendation
**Option B (with canary validation)** — Foundation + Parallel Batches. The foundation phase (theme + Layout) establishes all shared patterns. A single canary page (Settings) is built sequentially after the foundation to validate the full stack. Once validated, remaining pages are parallelized across 4 batches. This eliminates compound error amplification (where a subtle foundation error replicates across all parallel batches) at the cost of ~1 extra sequential step.

### Git Strategy
All work happens on a dedicated feature branch (`feat/ui-redesign`). No merge to main until all phases — including Phase 7 verification — pass. This addresses the all-or-nothing deployment risk: if execution stalls mid-way, main remains intact.

---

## Requirements Summary

### What We're Building
A complete visual rebuild of the Sentinel defacement monitoring frontend using shadcn/ui + Radix, Lucide icons, Recharts, and a teal/cyan brand color on dark mode. Same pages, same routes, same business logic — entirely new visual layer.

### What We're Preserving
- `frontend/src/contexts/AuthContext.jsx` — auth state, workspace switching (229 lines)
- `frontend/src/lib/api.js` — API fetch layer (138 lines)
- `frontend/src/lib/supabase.js` — Supabase client
- `frontend/src/components/ProtectedRoute.jsx` — route protection logic
- Route structure in `App.jsx` — imports may change but route paths/nesting stay identical

### What We're Replacing
- `frontend/src/index.css` — all 439 lines of legacy CSS
- `frontend/src/components/Layout.jsx` — all 296 lines (sidebar, nav, mobile overlay)
- `frontend/src/components/ui/*` — all 7 custom components (Button: 148 lines, Card: 69 lines, Badge, PageHeader, EmptyState, StatusDot, SkeletonLoader)
- All 13 page components in `frontend/src/pages/`
- All 4 admin pages in `frontend/src/pages/admin/`

---

## Acceptance Criteria

### Foundation
- [ ] shadcn/ui initialized with `components.json` configured for Tailwind v4
- [ ] `lucide-react` and `recharts` installed
- [ ] `clsx`, `tailwind-merge`, `class-variance-authority` installed
- [ ] `cn()` utility at `frontend/src/lib/utils.js`
- [ ] Dark theme configured with teal/cyan (`--primary: 192 91% 36%` HSL cyan-600 equivalent) as brand color
- [ ] CSS variables follow shadcn convention: `--background`, `--foreground`, `--card`, `--muted`, `--primary`, `--destructive`, `--border`, `--ring`, etc.
- [ ] `@import "tailwindcss"` preserved; old `@theme` block and all legacy CSS classes removed
- [ ] Fonts: Inter or system sans-serif for UI; JetBrains Mono for data (configurable via `--font-sans` / `--font-mono`)

### Layout
- [ ] Sidebar with Lucide icons, NavLink active states styled via `cn()` and Tailwind classes
- [ ] Workspace switcher using shadcn DropdownMenu (replaces custom dropdown)
- [ ] Mobile sidebar using shadcn Sheet component (replaces custom overlay)
- [ ] Trial banner with shadcn Alert styling
- [ ] Zero inline `style={}` in Layout.jsx

### Pages (all 17 protected + 4 auth)
- [ ] Each page imports only from `@/components/ui/*` (shadcn), `lucide-react`, `@/lib/api`, `@/contexts/AuthContext`
- [ ] Zero hand-rolled SVG icons — all replaced by Lucide components
- [ ] Zero inline `style={}` attributes — all styling via Tailwind utility classes
- [ ] All forms use shadcn Input, Select, Textarea, Label components
- [ ] All tables use shadcn Table components (Table, TableHeader, TableBody, TableRow, TableHead, TableCell)
- [ ] All modals/dialogs use shadcn Dialog
- [ ] All badges use shadcn Badge with custom variants for status semantics (success/warning/destructive)

### Dashboard (Rethought)
- [ ] Enhanced stat cards: shadcn Card + Recharts Sparkline + trend indicator (ArrowUp/ArrowDown Lucide icons) + Link click-through
- [ ] Uptime trend chart: Recharts AreaChart with period selector (shadcn Tabs or ToggleGroup for 24h/7d/30d)
- [ ] Activity feed: scrollable list with severity-colored indicators, relative timestamps, domain links
- [ ] Domain status map: CSS grid of domain cards with status-colored dot (StatusDot component), click-through to `/domains/:id`

---

## Implementation Steps

### Phase 0: Foundation Setup (Critical Path — Must Complete First)

**Step 0.1: Install Dependencies**
```bash
cd frontend
npm install lucide-react recharts clsx tailwind-merge class-variance-authority
npx shadcn@latest init
```
- Configure `components.json`: style=default, baseColor=slate, cssVariables=true, tailwindCss path=`src/index.css`, aliases: `@/components`, `@/lib`
- This creates `frontend/src/lib/utils.js` with the `cn()` function

**Step 0.2: Configure Theme**
- Replace `frontend/src/index.css` entirely
- New file structure:
  - `@import "tailwindcss"` at top
  - **CSS variables in `:root`** defining dark-mode values: `--background`, `--foreground`, `--card`, `--card-foreground`, `--popover`, `--popover-foreground`, `--primary` (teal/cyan), `--primary-foreground`, `--secondary`, `--muted`, `--muted-foreground`, `--accent`, `--accent-foreground`, `--destructive`, `--destructive-foreground`, `--border`, `--input`, `--ring`
  - **`@theme inline` block** referencing these CSS variables so Tailwind can generate utility classes like `bg-primary`, `text-muted-foreground`, etc. Without `@theme inline`, CSS variables exist but Tailwind utility classes cannot reference them.
  - Semantic status colors as CSS variables: `--status-healthy`, `--status-down`, `--status-warning`, `--status-pending`
  - `--font-sans: 'Inter', system-ui, sans-serif`
  - `--font-mono: 'JetBrains Mono', ui-monospace, monospace`
  - Minimal global resets (scrollbar styling, selection color, reduced-motion)
  - Zero legacy classes — no `.s-card`, `.stat-value`, `.form-input`, etc.

**Step 0.3: Install shadcn Components**
Install all needed shadcn components via CLI:
```bash
npx shadcn@latest add button card badge input label select textarea dialog dropdown-menu sheet table tabs avatar skeleton separator alert toggle-group tooltip scroll-area
```
These land in `frontend/src/components/ui/` (lowercase filenames: `button.jsx`, `card.jsx`, etc.) and will replace the 7 legacy components.

**Important:** Immediately delete the old uppercase component files (`Button.jsx`, `Card.jsx`, `Badge.jsx`, `PageHeader.jsx`, `EmptyState.jsx`, `StatusDot.jsx`, `SkeletonLoader.jsx`) and the barrel export `index.js` to avoid import ambiguity. shadcn generates lowercase filenames by convention.

**Step 0.4: Create Custom Composites**
Build composites that shadcn doesn't provide but the app needs:
- `frontend/src/components/ui/status-dot.jsx` — color-coded status indicator using `cn()` + Tailwind (`bg-emerald-500`, `bg-red-500`, etc.)
- `frontend/src/components/ui/page-header.jsx` — page title + subtitle + optional action slot using shadcn primitives
- `frontend/src/components/ui/empty-state.jsx` — centered message with icon + CTA button
- `frontend/src/components/ui/data-table.jsx` — wrapper around shadcn Table with sorting/filtering built in
- `frontend/src/components/ui/stat-card.jsx` — Card + stat value + Recharts Sparkline + trend arrow

**Step 0.5: Update Path Aliases**
- Add `resolve.alias` in `frontend/vite.config.js` for `@/` pointing to `src/`
- Create `frontend/jsconfig.json` with `{ "compilerOptions": { "baseUrl": ".", "paths": { "@/*": ["./src/*"] } } }` — required for ESLint resolution and IDE intellisense
- This enables shadcn's `@/components/ui/*` import convention

**Step 0.6: Component Migration Reference**
Create a reference artifact (in the plan or a shared doc) that all page executors must follow:

| Old Import | New Import | Old API | New API |
|---|---|---|---|
| `../components/ui/Card` `{Card, CardBody}` | `@/components/ui/card` `{Card, CardContent}` | `<CardBody>` | `<CardContent>` |
| `../components/ui/Card` `{CardHeader, CardFooter}` | `@/components/ui/card` `{CardHeader, CardFooter}` | same | same |
| `../components/ui/Button` `{Button}` | `@/components/ui/button` `{Button}` | `variant="primary"` | `variant="default"` |
| `../components/ui/Button` `{IconButton}` | `@/components/ui/button` `{Button}` | `<IconButton variant="ghost">` | `<Button variant="ghost" size="icon">` |
| `../components/ui/Badge` `variant="danger"` | `@/components/ui/badge` | `variant="danger"` | `variant="destructive"` |
| `../components/ui/Badge` `variant="warning"` | `@/components/ui/badge` | `variant="warning"` | custom variant (extend Badge) |
| `../components/ui/Badge` `variant="neutral"` | `@/components/ui/badge` | `variant="neutral"` | `variant="secondary"` |
| `../components/ui/Badge` `variant="success"` | `@/components/ui/badge` | `variant="success"` | custom variant (extend Badge) |
| `../components/ui/PageHeader` | `@/components/ui/page-header` | same | custom composite |
| `../components/ui/EmptyState` | `@/components/ui/empty-state` | same | custom composite |
| `../components/ui/StatusDot` | `@/components/ui/status-dot` | same | custom composite |
| `../components/ui/SkeletonLoader` `{Skeleton, SkeletonCard, SkeletonTable, SkeletonStats}` | `@/components/ui/skeleton` `{Skeleton}` | `<SkeletonStats count={4} />` | compose with `<Skeleton>` directly |
| Hand-rolled `<svg>` icons | `import { IconName } from "lucide-react"` | SVG path strings | `<Globe />`, `<AlertTriangle />`, etc. |

**Note on Badge variants:** shadcn Badge only ships with `default`, `secondary`, `destructive`, and `outline`. We need to extend the Badge component with custom `warning` and `success` variants for status semantics. This is done in Phase 0.3 after installing the base Badge, by editing the generated `badge.jsx` to add these variants to its `cva()` definition.

**Note on auth pages:** Login, Signup, ForgotPassword, AuthCallback, and AcceptInvite render **outside** the `<Layout>` wrapper (they are public routes in `App.jsx:37-41`). These pages need their own centering/container logic (e.g., `flex min-h-screen items-center justify-center`) rather than relying on the sidebar layout.

### Phase 1: Layout Rebuild

**Step 1.1: Rebuild Layout.jsx** (`frontend/src/components/Layout.jsx`)
- Replace all 296 lines
- Sidebar: `<nav>` with Lucide icon imports (`LayoutDashboard`, `Globe`, `AlertTriangle`, `Users`, `UserPlus`, `CreditCard`, `Settings`, `Shield`, `Building2`, `LogOut`)
- NavLink items styled with `cn()`: `cn("flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors", isActive ? "bg-accent text-accent-foreground" : "text-muted-foreground hover:bg-accent/50 hover:text-foreground")`
- WorkspaceSwitcher: shadcn `DropdownMenu` + `DropdownMenuTrigger` + `DropdownMenuContent` + `DropdownMenuItem`
- Admin section: conditional on `isAdmin` from `useAuth()`
- Mobile: shadcn `Sheet` component (side="left") replacing the custom overlay
- Trial banner: `Alert` variant with `AlertDescription` content
- Responsive: `hidden lg:flex` for desktop sidebar, Sheet for mobile

**Step 1.2: Update App.jsx Imports**
- Verify all page imports still work (file paths unchanged, only internal component code changes)
- No route changes needed

### Phase 2: Foundation Canary — Settings Page (Sequential, Before Parallel Batches)

**Purpose:** Validate the entire foundation stack (theme tokens, `cn()`, shadcn components, `@/` imports, Layout integration) by building one representative page before parallelizing. Settings is ideal because it is the simplest CRUD page (single form, no tables, no charts) — if the foundation has issues, they surface here with minimal rework.

**Step 2.1: Rebuild Settings** (`frontend/src/pages/Settings.jsx`)
- Card with form: workspace name Input + Label, email Input + Label, logo upload, WhatsApp number Input + Label
- Save Button (primary variant)
- All imports use `@/components/ui/*` convention
- Zero inline styles, zero legacy CSS classes
- Preserves: `api.auth.updateAgency()`

**Step 2.2: Canary Validation**
- `npm run build` passes
- `npm run lint` passes
- Settings page renders in dev server without console errors
- Theme tokens render correctly (teal/cyan accent, dark surfaces, correct fonts)
- Form elements are functional (input, submit)
- Page renders inside the rebuilt Layout (sidebar visible, navigation works)

**If canary fails:** fix foundation issues before proceeding to parallel batches. If canary passes: the foundation is validated and all remaining pages can safely parallelize.

### Phase 3: Auth Pages (Parallel Batch 1)

**Step 3.1: Login** (`frontend/src/pages/Login.jsx`)
- Centered Card with logo, email Input, password Input, Button (primary), Google OAuth Button (outline)
- Error display: shadcn Alert with destructive variant
- Success display: shadcn Alert with default variant
- All existing logic preserved: `useAuth().login`, `useAuth().loginWithGoogle`, `navigate(redirectTo)`

**Step 3.2: Signup** (`frontend/src/pages/Signup.jsx`)
- Same pattern as Login: Card + form fields + buttons
- Workspace name field added
- Preserves: `useAuth().signup`

**Step 3.3: ForgotPassword** (`frontend/src/pages/ForgotPassword.jsx`)
- Single email Input + Button
- Preserves: `api.auth.forgotPassword`

**Step 3.4: AuthCallback** (`frontend/src/pages/AuthCallback.jsx`)
- Loading state with Skeleton, minimal UI
- Preserves: OAuth callback handling

**Step 3.5: AcceptInvite** (`frontend/src/pages/AcceptInvite.jsx`)
- Invite acceptance UI with workspace context display
- Preserves: `api.invites.accept`

### Phase 4: Dashboard Rebuild (Parallel Batch 2)

**Step 4.1: Enhanced Stat Cards**
- Create `StatCard` component using shadcn Card + custom sparkline
- Props: `title`, `value`, `trend` (positive/negative/neutral), `trendValue`, `sparklineData`, `href`
- Sparkline: Recharts `AreaChart` (tiny, no axes, fill with primary color at 10% opacity)
- Trend: Lucide `TrendingUp` / `TrendingDown` icons in green/red
- 4 cards: Domains Monitored, Global Uptime %, Currently Down, SSL Warnings
- Wired to: `api.stats.getOverview()`

**Step 4.2: Uptime Trend Chart**
- Recharts `AreaChart` with `XAxis`, `YAxis`, `Tooltip`, `Area`
- Period selector: shadcn `ToggleGroup` with 24h/7d/30d options
- Card wrapper with title
- Wired to: `api.domains.uptime()` or equivalent endpoint

**Step 4.3: Activity Feed**
- `ScrollArea` containing a vertical timeline
- Each item: severity dot + message + relative timestamp + domain link
- Severity colors: emerald (resolved), red (critical), amber (warning), blue (info)
- Wired to: `api.incidents.list({ limit: 20 })`

**Step 4.4: Domain Status Map**
- CSS grid: `grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5`
- Each cell: mini Card with domain URL (truncated), StatusDot, last checked time
- Click navigates to `/domains/:id`
- Wired to: `api.domains.list()`

**Step 4.5: Dashboard Page Assembly**
- `frontend/src/pages/Dashboard.jsx` — complete rewrite
- Layout: stat cards row → uptime chart (2/3 width) + activity feed (1/3 width) → domain status map (full width)
- All data fetching preserved from current `useEffect` + `Promise.all` pattern

### Phase 5: Core CRUD Pages (Parallel Batch 3)

**Step 5.1: Domains** (`frontend/src/pages/Domains.jsx`)
- PageHeader with "Add Domain" Button
- shadcn Table with columns: Status (StatusDot), URL, Client, Last Checked, Actions
- Add domain: shadcn Dialog with form (Input for URL, Select for client, Select for check interval)
- Delete: Dialog confirmation
- Preserves: `api.domains.list()`, `api.domains.create()`, `api.domains.delete()`

**Step 5.2: Domain Detail** (`frontend/src/pages/DomainDetail.jsx`)
- PageHeader with domain URL + StatusDot + "Check Now" Button
- Tabs (shadcn Tabs): Overview / Incidents / Settings
- Overview tab: baseline screenshot (if exists), uptime stats, SSL info
- Incidents tab: Table of domain-specific incidents
- Settings tab: edit form (check interval, active toggle)
- Preserves: `api.domains.get()`, `api.domains.update()`, `api.domains.check()`, `api.baselines.get()`

**Step 5.3: Clients** (`frontend/src/pages/Clients.jsx`)
- PageHeader with "Add Client" Button
- Card grid or Table with: name, email, domain count, actions
- Add/Edit client: Dialog with form
- Preserves: `api.clients.list()`, `api.clients.create()`, `api.clients.update()`, `api.clients.delete()`

**Step 5.4: Incidents** (`frontend/src/pages/Incidents.jsx`)
- PageHeader with subtitle
- Filter bar: type Select, severity Select, date range inputs
- shadcn Table: timestamp, domain, type Badge, severity Badge, status, details
- Preserves: `api.incidents.list({ ...params })`

**Step 5.5: Team** (`frontend/src/pages/Team.jsx`)
- PageHeader with "Invite Member" Button
- Members: Table with name/email, role Badge, actions (change role, remove)
- Invites: Table with pending invites, revoke action
- Invite dialog: email Input + role Select
- Preserves: `api.invites.list()`, `api.invites.create()`, `api.invites.revoke()`, membership operations

### Phase 6: Supporting Pages (Parallel Batch 3, continued)

**Step 6.1: Billing** (`frontend/src/pages/Billing.jsx`)
- Current plan Card with status Badge
- Plan comparison cards (starter/professional/enterprise)
- Upgrade/downgrade Button actions
- Cancel subscription flow with Dialog confirmation
- Preserves: `api.billing.plans()`, `api.billing.current()`, `api.billing.checkout()`, `api.billing.cancel()`, `api.billing.reactivate()`

**Step 6.2: Invoices** (`frontend/src/pages/Invoices.jsx`)
- Table: date, amount, status Badge, plan, period, actions
- Preserves: `api.billing.invoices()`

**Step 6.3: Settings is already built in Phase 2 (canary). Skip.**

### Phase 7: Admin Pages (Parallel Batch 4)

**Step 7.1: AdminDashboard** (`frontend/src/pages/admin/AdminDashboard.jsx`)
- Stat cards: total workspaces, total domains, active incidents, system health
- Preserves: `api.admin.stats()`

**Step 7.2: AdminAgencies** (`frontend/src/pages/admin/AdminAgencies.jsx`)
- Table: workspace name, plan, status, domain count, created date, actions
- Detail/edit Dialog
- Preserves: `api.admin.agencies.list()`, `api.admin.agencies.update()`

**Step 7.3: AdminDomains** (`frontend/src/pages/admin/AdminDomains.jsx`)
- Table: URL, workspace, status, last checked, incidents
- Filters: status, workspace
- Preserves: `api.admin.domains()`

**Step 7.4: AdminIncidents** (`frontend/src/pages/admin/AdminIncidents.jsx`)
- Table: similar to user Incidents page but across all workspaces
- Preserves: `api.admin.incidents()`

### Phase 8: Cleanup & Verification

**Step 8.1: Remove Legacy Files**
- Verify no remaining uppercase component files in `components/ui/` (should have been deleted in Phase 0.3)
- Remove any orphaned CSS animation classes
- Verify `components/ui/index.js` barrel is deleted (each component imported individually via `@/components/ui/card` etc.)

**Step 8.2: Verification Sweep**
- `grep -r 'style={{' frontend/src/pages/ frontend/src/components/` → zero matches (no inline styles)
- `grep -r 'var(--color-' frontend/src/` → zero matches (old token system gone)
- `grep -r 's-card\|stat-value\|mono-tag\|th-cell\|td-cell\|form-input' frontend/src/` → zero matches
- `grep -r '<svg' frontend/src/pages/ frontend/src/components/Layout.jsx` → zero matches (all Lucide)
- Build passes: `npm run build` exits 0
- Lint passes: `npm run lint` exits 0

**Step 8.3: Visual Smoke Test**
- Start dev server: `npm run dev`
- Verify: login page renders with teal/cyan branding
- Verify: dashboard shows all 4 components (stat cards, uptime chart, activity feed, domain map)
- Verify: sidebar navigation works, workspace switcher works
- Verify: mobile responsive (sidebar Sheet opens/closes)
- Verify: all pages load without console errors

---

## Risks and Mitigations

| Risk | Likelihood | Impact | Mitigation |
|------|-----------|--------|------------|
| shadcn/ui + Tailwind v4 incompatibility | Low | High | shadcn has supported Tailwind v4 since early 2025; use `npx shadcn@latest` to get v4-aware templates |
| Breaking API wiring during page rebuild | Medium | High | Each page's `useEffect` + `api.*` calls are copied verbatim; only the JSX return changes |
| Recharts bundle size bloats frontend | Low | Medium | Import only needed chart components (`AreaChart`, `XAxis`, etc.), not the full library |
| Inconsistency between parallel page batches | Medium | Medium | Canary page validates foundation; Component Migration Reference ensures consistent API usage; shared layout conventions below |
| ProtectedRoute logic breaks with Layout change | Low | High | ProtectedRoute only checks auth state and renders `<Outlet />`; Layout wraps Outlet — logic is independent of visual layer |
| Foundation error amplifies across batches | Medium | High | Canary page (Settings, Phase 2) catches foundation errors before parallelization begins |
| All-or-nothing deployment (app broken mid-migration) | Medium | High | All work on `feat/ui-redesign` branch; no merge to main until Phase 8 verification passes |

### Shared Layout Conventions (Input to All Parallel Batches)

All page executors must follow these conventions for consistency:

- **Page container:** `<div className="space-y-6">` wrapping all page content
- **Card gaps:** `gap-4` between cards in a grid, `gap-6` between major sections
- **Table wrapper:** shadcn Table inside a Card with no padding on CardContent (`<CardContent className="p-0">`)
- **Dialog widths:** `sm:max-w-md` for forms, `sm:max-w-lg` for complex dialogs
- **Form field spacing:** `space-y-4` between form fields, Label above Input
- **Page header pattern:** `<PageHeader>` custom composite with title, optional subtitle, optional action Button
- **Empty states:** `<EmptyState>` custom composite centered in parent, with icon + message + CTA

---

## Verification Steps

1. **Build verification:** `cd frontend && npm run build` — zero errors
2. **Lint verification:** `cd frontend && npm run lint` — zero errors
3. **Zero legacy check:** grep commands from Step 7.2 return no matches
4. **Zero inline styles:** `grep -rn 'style={{' frontend/src/pages/ frontend/src/components/` returns no matches
5. **Zero hand-rolled SVGs:** `grep -rn '<svg' frontend/src/pages/ frontend/src/components/Layout.jsx` returns no matches
6. **All pages render:** dev server starts, each route loads without console errors
7. **Dashboard components:** all 4 new Dashboard elements visible and populated with data
8. **Mobile responsive:** sidebar Sheet opens/closes on narrow viewport
9. **Brand color:** teal/cyan visible in nav accents, buttons, focus rings

---

## ADR (Architecture Decision Record)

### Decision
Rebuild the Sentinel frontend visual layer using shadcn/ui + Radix primitives, Lucide icons, and Recharts, with a teal/cyan dark-mode theme, executed via a foundation-first + parallel-batch approach.

### Drivers
1. User requires zero legacy visual carry-over — all inline styles and custom CSS must go
2. shadcn/ui provides accessible, composable primitives that pair naturally with Tailwind v4 (already installed)
3. Dashboard rethink requires charting (Recharts) and richer data presentation components
4. 17+ pages to rebuild — parallelization is necessary for reasonable delivery speed

### Alternatives Considered
1. **Sequential rebuild** — safer but 3-4x slower; Dashboard delivered last despite being highest-value change
2. **Incremental migration** — invalidated by user requirement for zero legacy carry-over

### Why Chosen
Foundation + parallel batches balances speed with consistency. The foundation phase (theme + Layout) establishes all shared patterns. Once stable, pages are independent consumers of shadcn/ui + api.js + AuthContext. Risk of drift is mitigated by shadcn's built-in consistency and the Phase 7 verification sweep.

### Consequences
- **Positive:** Clean, modern, consistent UI; accessible components via Radix; easy to extend with new shadcn components; smaller CSS footprint (Tailwind purges unused); canary validation prevents compound error amplification
- **Negative:** All 17+ pages must be rebuilt before the frontend is usable (mitigated by feature branch); initial setup of shadcn with Tailwind v4 may require configuration tuning
- **Neutral:** Bundle size may slightly increase (Recharts, Radix) or decrease (purged Tailwind vs. custom CSS) — net effect likely minimal

### Follow-ups
- Consider adding shadcn's `sonner` for toast notifications (currently not implemented)
- Consider adding shadcn's `command` (cmdk) for a spotlight/command palette in a future iteration
- Monitor Recharts bundle impact; consider `recharts-scale` or lazy loading charts if needed

---

## Changelog
- v1.0 (2026-04-16): Initial plan generated from deep-interview spec
- v1.1 (2026-04-16): Architect review applied:
  - Fixed theme approach: `@theme inline` + `:root` CSS variables (not `@layer base`)
  - Added `jsconfig.json` creation for ESLint/IDE alias resolution
  - Added Component Migration Reference table (Step 0.6)
  - Added Phase 2: Foundation Canary (Settings page validates stack before parallelization)
  - Specified shadcn lowercase filename convention + immediate legacy file deletion
  - Added shared layout conventions for parallel batch consistency
  - Added git branching strategy (`feat/ui-redesign`)
  - Noted auth pages render outside Layout (need own centering logic)
  - Extended Badge with custom `warning`/`success` variants
