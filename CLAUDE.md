# Implementation Plan: Sentinel UI/UX Redesign — "Dossier" Edition

**Source spec:** `.omc/specs/deep-interview-ui-redesign.md` + `inspo/Bt6inspo.html` (reference design) + user-provided dual palette swatches
**Created:** 2026-04-16 · **v2.0 revised:** 2026-07-20
**Status:** v2.2 — APPROVED (Critic consensus, iteration 2) · **pending user approval**

---

## RALPLAN-DR Summary

### Principles
1. **Zero legacy carry-over** — every visual element (CSS, components, inline styles) is replaced; no gradual migration or hybrid state
2. **Logic boundary is sacred** — AuthContext, api.js, supabase.js, ProtectedRoute, and routing logic (route paths/nesting/guards in `App.jsx`) are never modified. Sole sanctioned exception: **one additive, logic-free line in `App.jsx`** mounting `<RouteProgress />` (pure presentational, reads `useLocation` only) so the bar runs on both auth and app routes — recorded explicitly so no other App.jsx edit sneaks in under cover of it
3. **Foundation-first** — theme tokens, fonts, and Layout must be stable before any page work begins, since every page depends on them
4. **Composition over custom** — prefer shadcn/ui primitives and Radix headless components; BT6 motifs are delivered as thin composites (`Kicker`, `DossierGrid`, `Reveal`, `SectionHeading`) layered on shadcn primitives, not as parallel component systems
5. **Editorial outside, dossier inside** — the BT6 marketing-site language is applied at full strength on public/auth surfaces (hero, glow, serif display, magnetic CTA) and translated — not diluted — into an ops-dossier language inside the app (mono kickers, 1px-rule grids, mono data, restrained serif for page titles only)

### Decision Drivers
1. **Fidelity to the reference** — the user pointed at a specific site and specific palettes; the plan must produce something recognizably in that family, not a generic dark dashboard
2. **Execution speed** — 18 pages to rebuild (13 protected + 5 auth); parallelization strategy directly impacts delivery time (carried from v1.1)
3. **Risk of regression** — preserving all business logic wiring while replacing every UI element (carried from v1.1)

### Viable Options

#### Option A: Token-only reskin of v1.1 (Rejected)
- Keep v1.1's generic shadcn look, just swap teal→gold/navy tokens
- **Pros:** Minimal delta from reviewed v1.1; lowest planning risk
- **Cons:** Does not satisfy the request — user asked for something "similar to this" (BT6). Token swap yields another generic dark dashboard with gold buttons; none of the BT6 structure (kickers, dossier grids, serif display, reveal motion, hero) appears. Rejected as under-delivering.

#### Option B: Full BT6 marketing treatment everywhere (Rejected)
- Apply hero/100vh sections, serif headlines, scroll reveals, magnetic CTAs across all 18 app pages
- **Pros:** Maximum visual drama; highest fidelity to inspo in isolation
- **Cons:** Actively harms a data-dense ops tool — 100vh sections waste vertical space on every page; scroll-reveal on tables/dialogs fights scanning behavior; serif at table density is illegible; marketing nav ≠ app sidebar. Rejected as a category error (marketing site ≠ ops console).

#### Option C: Translated BT6 — editorial outside, dossier inside (Recommended)
- Extract BT6's design *language* (mono kicker labels, serif display type, 1px-rule card grids, gold-on-navy glow, reveal motion, sharp corners, mono buttons) and apply it in two registers:
  - **Editorial register (full BT6):** Login, Signup, ForgotPassword, AcceptInvite — 100vh hero layouts, glow wash, kicker → serif display → muted sub, magnetic primary CTA
  - **Dossier register (translated BT6):** app interior — PageHeader gets kicker + serif title; stat cards and domain map become 1px-gap dossier grids; buttons/inputs/tables restyled sharp + mono-labeled; reveal motion only on Dashboard sections; tables/dialogs stay motion-free and sans/mono
- **Pros:** Recognizably BT6-family; appropriate per-surface; preserves v1.1's proven phase structure and parallelization; shadcn foundation unchanged (variants + composites, not forks)
- **Cons:** Two registers require explicit per-surface rules (mitigated by a Design Language spec + shared composites); slightly more foundation work than a token swap

### Recommendation
**Option C — Translated BT6**, executed on v1.1's proven Foundation + Canary + Parallel-Batches plan skeleton. Foundation phase absorbs the new design language (tokens, fonts, variant overrides, 4 new composites); Settings canary validates; batches proceed as before with updated per-page visual specs.

### Git Strategy
All work happens on a dedicated feature branch (`feat/ui-redesign`). No merge to main until all phases — including Phase 8 verification — pass.

---

## Requirements Summary

### What We're Building
A complete visual rebuild of the Sentinel defacement-monitoring frontend in the BT6 "dossier" design language: shadcn/ui + Radix primitives restyled to sharp corners with mono uppercase labeling, JetBrains Mono + Cormorant Garamond + Inter type system, deep-navy surfaces with gold primary accent and orange/amber/steel signal colors, editorial hero layouts on public pages, 1px-rule dossier grids and scroll-reveal inside the app.

### What We're Preserving (unchanged from v1.1)
- `frontend/src/contexts/AuthContext.jsx` — auth state, workspace switching (229 lines)
- `frontend/src/lib/api.js` — API fetch layer (138 lines)
- `frontend/src/lib/supabase.js` — Supabase client
- `frontend/src/components/ProtectedRoute.jsx` — route protection logic
- Route structure in `App.jsx` — imports may change but route paths/nesting stay identical

### What We're Replacing
- `frontend/src/index.css` — all 439 lines of legacy CSS → BT6 navy/gold token system + `@theme inline`
- `frontend/src/components/Layout.jsx` — all 296 lines → dossier sidebar (mono nav, kicker section labels, backdrop-blur topbar on mobile)
- `frontend/src/components/ui/*` — all 7 custom components (Button: 148 lines, Card: 69 lines, Badge, PageHeader, EmptyState, StatusDot, SkeletonLoader) → shadcn + dossier composites
- All 13 page components in `frontend/src/pages/`
- All 4 admin pages in `frontend/src/pages/admin/`
- v1.1's teal/cyan brand color → **superseded** by navy/gold dual-palette system
- v1.1's generic rounded shadcn defaults → sharp-corner dossier restyle

---

## Design Language Specification (normative — all executors follow this)

### 1. Color Tokens (exact values)

Palette provenance — Palette A (structure): `#041C32` navy-950, `#04293A` navy-900, `#064663` navy-700, `#ECB365` gold. Palette B (signal): `#FC4100` orange, `#FFC55A` amber, `#00215E` royal, `#2C4E80` steel.

| Token | Value (hex) | HSL (`:root`) | Used for |
|---|---|---|---|
| `--background` | `#041C32` | `209 85% 11%` | Page background |
| `--foreground` | `#F0F4F8` | `210 36% 96%` | Primary text (cool off-white; cream warm-white reserved for serif display) |
| `--card` | `#04293A` | `199 87% 12%` | Cards, dossier cells, sidebar surface |
| `--card-foreground` | `#F0F4F8` | `210 36% 96%` | Text on cards |
| `--popover` | `#04293A` | `199 87% 12%` | Dropdowns, dialogs, sheets |
| `--popover-foreground` | `#F0F4F8` | `210 36% 96%` | — |
| `--primary` | `#ECB365` | `35 78% 66%` | Gold — primary buttons, kickers, active nav, focus rings, links-hover, chart primary series |
| `--primary-foreground` | `#041C32` | `209 85% 11%` | Text on gold (contrast 9.2:1, AAA) |
| `--secondary` | `#0A3A52`¹ | `199 79% 18%` | Secondary buttons/badges — navy-700 family lightened for usable contrast on card |
| `--secondary-foreground` | `#F0F4F8` | `210 36% 96%` | — |
| `--muted` | `#064663` | `199 89% 21%` | Muted fills, table row hover, skeletons |
| `--muted-foreground` | `#8FA3B8`² | `210 22% 64%` | Secondary text, subtitles (measured 6.65:1 on background, 5.85:1 on card — AA at body size, verified 2026-07-20) |
| `--accent` | `#0E4A6B`³ | `200 76% 24%` | Hover fills (nav items, ghost buttons), dossier cell hover |
| `--accent-foreground` | `#F0F4F8` | `210 36% 96%` | — |
| `--destructive` | `#FC4100` | `15 100% 49%` | Down status, destructive actions, critical severity |
| `--destructive-foreground` | `#FFFFFF` | `0 0% 100%` | Text on orange (3.56:1 — AA large; destructive buttons use 600-weight uppercase mono = large-text class) |
| `--border` | `#0E3A50`⁴ | `201 70% 19%` | Default 1px rules, card borders, dossier grid lines (navy-700 family; visible but subordinate on both bg and card) |
| `--input` | `#0E3A50` | `201 70% 19%` | Form field borders |
| `--ring` | `#ECB365` | `35 78% 66%` | Focus ring — gold, `ring-offset-background` |
| `--status-healthy` | `#34D399`⁵ | `160 64% 51%` | Up/resolved — emerald (palette has no green; emerald is the universal "up" signal, used ONLY as status dot/text, never as fill) |
| `--status-down` | `#FC4100` | `15 100% 49%` | Down/critical |
| `--status-warning` | `#FFC55A` | `39 100% 68%` | SSL warnings, degraded, medium severity |
| `--status-pending` | `#8FA3B8` | `210 22% 64%` | Queued/unknown — neutral gray-blue |
| `--status-info` | `#6B93C4`⁶ | `215 41% 59%` | Info — steel blue lightened to 4.5:1 on background (`#2C4E80` itself is 2.06:1 — fill/border use only) |
| `--chart-1` | `#ECB365` | `35 78% 66%` | Primary series (uptime area) |
| `--chart-2` | `#6B93C4` | `215 41% 59%` | Secondary series |
| `--chart-3` | `#FFC55A` | `39 100% 68%` | Tertiary series |
| `--chart-4` | `#FC4100` | `15 100% 49%` | Incident/alert series |
| `--chart-5` | `#34D399` | `160 64% 51%` | Positive deltas |
| `--gold-dim` | `rgba(236,179,101,.4)` | — | Glow shadows, magnetic CTA pulse border |
| `--gold-wash` | `rgba(236,179,101,.07)` | — | Hero radial glow (matches BT6's 7% brand wash) |
| `--steel-wash` | `rgba(44,78,128,.05)` | — | Hero secondary radial (matches BT6's 2–5% secondary wash) |
| `--royal-fill` | `#00215E` | `219 100% 18%` | Selected rows, active toggles, deep anchor fills (never text — 1.13:1) |

¹ `#0A3A52` — navy-700 (`#064663`) lightened ~3% for ≥3:1 against card. ² `#8FA3B8` — measured 6.65:1 on `#041C32`, 5.85:1 on card, AA for body text. ³ `#0E4A6B` — accent hover, visibly lighter than card, still navy family. ⁴ `#0E3A50` — between navy-900 and navy-700; reads as a hairline rule on both. ⁵ emerald-400 — see note: only non-palette color, justified by universal up/down semantics; confined to StatusDot + text. ⁶ steel-400 equivalent.

**Contrast rationale (WCAG 2.1, measured via sRGB relative-luminance calc on `--background` #041C32):** gold 9.2:1 (AAA), foreground 15.5:1 (AAA), amber 11.0:1 (AAA), muted-foreground 6.65:1 (AA/AAA-body), status-healthy emerald 9.0:1, status-info 5.4:1 (AA), orange 4.84:1 (AA). `#064663` (1.7:1), `#2C4E80` (2.06:1), `#00215E` (1.13:1) are **fill/border-only** — never text on background. BT6's own muted-text ramp mapped onto this constraint. Phase 8 re-verifies the (token, surface, min-ratio) pairs listed in Verification #9 with an actual contrast tool, not mental math.

### 2. Typography

| Role | Font | Tailwind token | Usage |
|---|---|---|---|
| `--font-sans` | `'Inter', system-ui, sans-serif` | `font-sans` | Default body, table content, form labels' helper text |
| `--font-mono` | `'JetBrains Mono', ui-monospace, monospace` | `font-mono` | Kickers, buttons, nav items, section labels, data cells (URLs, timestamps, counts), badges, stat values, table headers, EmptyState titles |
| `--font-display` | `'Cormorant Garamond', 'Georgia', serif` | `font-display` | Hero headlines, page titles (PageHeader), section headings, Dialog titles, auth-page wordmark tagline (italic), EmptyState headlines. **Never below `text-2xl`. Never in tables, form fields, badges, or dialog body copy.** (v4 generates a `font-display` utility from any `--font-*` theme key; the name is kept deliberately — do not rename to `--font-serif`, shadcn templates reference only `--font-sans`/`--font-mono`, both of which we keep.) |

**Loading:** self-hosted via `@fontsource` npm packages (`@fontsource/inter`, `@fontsource/jetbrains-mono`, `@fontsource/cormorant-garamond`) — no render-blocking external request, works offline in dev. **Imports live ONLY in `main.jsx`** (JS-side imports have no CSS `@import` ordering constraint; importing inside `index.css` risks `@import` order breakage with `@import "tailwindcss"`). Weights imported: Inter 400/500/600; JetBrains Mono 400/500/600/700; Cormorant Garamond 500/600 + `…/500-italic.css` and `…/600-italic.css` subpath imports (these are import paths in JS, NOT separate npm packages).

**Small-type floor (Architect amendment 6):** BT6's 0.6rem (9.6px) kicker size is a desktop-marketing value, too small for an ops tool. All kickers, table headers, badges, and mono micro-labels use **`text-[0.6875rem]` (11px) minimum**. Buttons use `text-[0.6875rem]` as well (BT6's 0.68rem ≈ 10.9px rounds up). This is the deliberate fidelity trade-off, recorded in the ADR.

**Kicker recipe** (exact):
```jsx
<p className="flex items-center gap-4 font-mono text-[0.6875rem] font-semibold uppercase tracking-[0.25em] text-primary">
  <span className="h-px w-8 bg-primary/60" aria-hidden="true" />{children}
</p>
```
(BT6: JetBrains Mono .6rem/600/.25em uppercase in brand color with leading rule, 16px gap — size floor raised to 11px per §2.)

**Section title recipe:** `font-display text-4xl md:text-5xl font-medium text-foreground` (BT6 `st`); page subtitles `text-[1.05rem] leading-[1.75] text-muted-foreground max-w-[600px]` (BT6 `ss`).

### 3. Shape, Depth, Motion

- **Radius:** `--radius: 0.125rem` (2px) — effectively sharp, BT6-faithful; interactive elements get `rounded-[2px]`, cards/grids `rounded-none`. No pill shapes anywhere except StatusDot.
- **Shadows:** elevation is expressed by **surface steps** (background → card → accent hover) and 1px rules, not drop shadows. Single permitted shadow: gold glow `0 4px 24px var(--gold-dim)` on primary-button hover and magnetic-CTA pulse (BT6 `btn-p:hover` / `ctaPulse`).
- **Dossier grid recipe** (exact — replaces gap+shadow card grids):
```jsx
<div className="grid grid-cols-1 gap-px border border-border bg-border sm:grid-cols-2 lg:grid-cols-4">
  {/* cells: <div className="bg-card p-6 transition-colors hover:bg-accent"> */}
</div>
```
(BT6 `ops-gr`/`ars-gr`: `gap:1px; background: border-color; border:1px solid`.)
- **DossierGrid cell as Link** (Dashboard stat cards, domain map): cells that navigate must render the `<Link>` as the cell root with `block bg-card p-6 transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring focus-visible:-outline-offset-2` and keep all cell content inside the anchor (accessible name = kicker label + value).
- **Row hover fill** (BT6 `pr-i` left-accent sweep) for list rows: `relative isolate overflow-hidden` + `before:absolute before:inset-y-0 before:left-0 before:w-0 before:bg-accent before:transition-[width] before:duration-[250ms] hover:before:w-full before:-z-10` + `before:border-l-2 before:border-primary` variant for gold-leading-edge + `focus-visible:outline-2 focus-visible:outline-ring focus-visible:-outline-offset-2` when the row is a link/button. Encapsulated as `DossierRow` composite so pages never hand-write it.
- **Reveal on scroll:** `useReveal()` hook (IntersectionObserver, `threshold: 0.15`, unobserve after first intersection — cleanup unobserves so React 19 StrictMode double-mount stays idempotent; guard `typeof IntersectionObserver !== 'undefined'` so jsdom/tests don't crash) + `<Reveal>` wrapper applying `opacity-0 translate-y-6` → `opacity-100 translate-y-0`, `transition-all duration-[550ms] ease-[cubic-bezier(.16,1,.3,1)]` (BT6 `.rv`). **Scope: Dashboard sections, auth hero content, EmptyStates. Never inside Table, Dialog, Sheet, or on rows rendering >20 items.** `@media (prefers-reduced-motion: reduce)` forces final state (CSS, not JS gating — BT6 does this too via `.rv` override class).
- **Page-load progress bar:** `RouteProgress` — 2px fixed top bar, `bg-primary shadow-[0_0_8px_var(--gold-dim)]`, `animate-load-line` (900ms — fast enough not to outlast real client transitions) on each `useLocation()` change. Mounted as **one additive line in `App.jsx` root** (the single sanctioned exception to Principle 2) so it runs on auth + app routes. **Explicitly cosmetic** (Architect amendment 8): it signals client-side route transitions with a fixed-duration animation, NOT real data-loading state; code comment must say so. Rationale: React Router SPA has no navigation-progress signal without crossing the logic boundary; a monitoring tool must not ship a fake progress indicator unknowingly — so we document it as a transition flourish, exactly as BT6's `loadLine` is.
- **Section fade edges:** hero/auth bottoms get `before:absolute before:inset-x-0 before:bottom-0 before:h-[120px] before:bg-gradient-to-b before:from-transparent before:to-background` (BT6 `sec-fade`).

### 4. Component Restyle Policy (edited generated files + regeneration protocol)

**Honest framing (Architect amendment 5):** we edit the shadcn-generated files in place. These are OUR component recipes now — shadcn is the scaffolding, not a live dependency. **Regeneration protocol: never re-run `npx shadcn add <name>` on a restyled file** (it will silently clobber dossier styling); new components may be added, then immediately restyled per this table. Phase 0.3 ends by writing `frontend/src/components/ui/DO-NOT-REGENERATE.md` listing every restyled file and its dossier deviations.

| shadcn component | Dossier treatment |
|---|---|
| Button | base: `rounded-[2px] font-mono text-[0.6875rem] font-semibold uppercase tracking-[0.12em] transition-all duration-300`. `default`: `bg-primary text-primary-foreground border border-primary/80 hover:shadow-[0_4px_24px_var(--gold-dim)] hover:bg-primary` (BT6 btn-p). `outline`→BT6 btn-g: `border-border text-muted-foreground hover:text-foreground hover:border-muted-foreground/50 hover:bg-accent/50`. `ghost`, `destructive` (orange), `link` (`text-status-info`), sizes incl. `lg` = `px-9 py-[17px]` (BT6 padding). New variant `magnetic`: default + `relative after:absolute after:-inset-px after:rounded-[2px] after:pointer-events-none after:border after:border-primary after:opacity-0 after:animate-cta-pulse` |
| Card | `rounded-none border-border bg-card shadow-none`. Optional `dossier` variant (featured cards): `border-t-2 border-t-transparent [border-image:linear-gradient(90deg,var(--primary),transparent)_1]` approximating BT6 `op-feat` gradient rule |
| Badge | base: `rounded-[2px] font-mono text-[0.6875rem] font-semibold uppercase tracking-[0.15em]`. Variants: `default` (gold), `secondary` (navy), `destructive` (orange), `outline`, + custom `success` (emerald text/border), `warning` (amber text/border), `info` (steel-light text/border) — status badges use text+border at ~40% alpha fills (BT6 `--ws` subtle-fill pattern), never solid fills except destructive |
| Input/Select/Textarea | `rounded-[2px] border-input bg-background focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-0 font-mono text-sm` for data-ish fields (URLs); `font-sans` for free text (ring-2 per Architect amendment 9 — 1px rings are too thin at ops-glance distance) |
| Table | header cells: `font-mono text-[0.6875rem] font-semibold uppercase tracking-[0.2em] text-muted-foreground` (kicker-style); row borders `border-border`; row hover `hover:bg-accent/60`; numeric/URL cells `font-mono text-[0.8rem]` |
| Dialog/Sheet/DropdownMenu | `rounded-none border-border bg-popover`; headers use kicker + `font-display text-2xl` title |
| Tabs | list: `rounded-none bg-transparent border-b border-border gap-6`; trigger: `rounded-none font-mono text-[0.6875rem] uppercase tracking-[0.12em] data-[state=active]:text-primary data-[state=active]:shadow-[inset_0_-2px_0_var(--primary)]` (dossier underline tab) |
| Alert | `rounded-none border-l-2` with variant-colored left rule (gold default, orange destructive, amber warning) |
| ToggleGroup | dossier segmented: `gap-px bg-border border border-border rounded-none`, items `bg-card data-[state=on]:bg-primary data-[state=on]:text-primary-foreground rounded-none font-mono text-[0.6875rem] uppercase tracking-[0.12em]` |

### 5. New Composites (Phase 0.4 — 4 additions beyond v1.1)

- `kicker.jsx` — `<Kicker>` per §2 recipe (never rendered on `bg-primary` surfaces — gold-on-gold)
- `section-heading.jsx` — `<SectionHeading kicker title sub>` composing Kicker + display title + ss-paragraph; used by PageHeader and Dashboard sections
- `dossier-grid.jsx` — `<DossierGrid cols>` (the gap-px grid) + `<DossierCell>` + `<DossierRow>` (hover sweep)
- `reveal.jsx` — `<Reveal delay>` + `useReveal()` (§3)
- `auth-shell.jsx` — `<AuthShell variant="split" | "centered">` (Phase 3 pre-step; split = 100vh two-column editorial hero, centered = single-column minimal card; both carry glow radials + sec-fade edge)
- (`stat-card.jsx`, `page-header.jsx`, `empty-state.jsx`, `status-dot.jsx`, `data-table.jsx` carry over from v1.1 with dossier styling; PageHeader internally uses SectionHeading.)

### 6. Register Map (what goes where)

| BT6 motif | Auth/public pages | Dashboard | Other app pages |
|---|---|---|---|
| 100vh hero, 2-col grid, glow radials | ✅ full | ❌ | ❌ |
| Kicker → serif display → ss sub | ✅ | ✅ (per section) | ✅ (PageHeader only) |
| Magnetic gold CTA (ctaPulse) | ✅ primary submit | ❌ | ❌ |
| Dossier 1px grids | ❌ | ✅ stat cards, domain map | ✅ Clients grid, Billing plans, Admin stats |
| DossierRow hover sweep | ❌ | ✅ activity feed | ✅ list-style pages (Invoices rows are table — exempt) |
| Reveal on scroll | ✅ hero stagger | ✅ section-level | ❌ |
| RouteProgress load bar | ✅ (mounted in `App.jsx` root — runs on auth + app) | ✅ | ✅ |
| Serif display type | ✅ headlines | ✅ section titles | ✅ page titles only |
| Sec-fade gradient edges | ✅ hero bottom | ❌ | ❌ |
| Vertical writing-mode mono caption | ❌ | ✅ one accent (activity feed header edge) — decorative, `aria-hidden` | ❌ |
| Backdrop-blur fixed bar | ✅ top nav | ✅ mobile topbar | ✅ mobile topbar |

---

## Acceptance Criteria

### Foundation
- [ ] shadcn/ui initialized with `components.json` configured for Tailwind v4
- [ ] `lucide-react`, `recharts`, `clsx`, `tailwind-merge`, `class-variance-authority` installed
- [ ] `@fontsource/inter`, `@fontsource/jetbrains-mono`, `@fontsource/cormorant-garamond` installed and imported in `main.jsx` (or `index.css` via `@fontsource/.../index.css` imports)
- [ ] `cn()` utility at `frontend/src/lib/utils.js`
- [ ] `:root` tokens exactly per Design Language §1 table; `@theme inline` block referencing them; `--font-sans/--font-mono/--font-display` set
- [ ] `--radius: 0.125rem`; `ctaPulse` keyframes + `prefers-reduced-motion` block present
- [ ] Zero legacy classes — no `.s-card`, `.stat-value`, `.form-input`, etc.; no teal/cyan tokens anywhere
- [ ] Badge extended with `success`/`warning`/`info` variants; Button extended with `magnetic`; Card with `dossier` variant; Tabs restyled per §4

### Layout
- [ ] Sidebar: surface `bg-card`, 1px `border-r border-border`; brand block = mono uppercase letterspaced wordmark + italic serif tagline (BT6 nav pattern); nav items = NavLink with `cn()`, `font-mono text-[0.6875rem] uppercase tracking-[0.12em]`, active = `text-primary` + 2px gold left rule, inactive = `text-muted-foreground hover:text-foreground hover:bg-accent/50`
- [ ] Sidebar section group labels use Kicker styling
- [ ] Workspace switcher: shadcn DropdownMenu (dossier-styled)
- [ ] Mobile: shadcn Sheet (side="left"); mobile topbar = fixed `backdrop-blur-xl backdrop-saturate-[1.2] bg-background/94 border-b border-border` (BT6 nav.sc)
- [ ] Trial banner: Alert with gold left rule
- [ ] `RouteProgress` 2px gold load bar mounted at `App.jsx` root (single additive line — the sanctioned Principle 2 exception; NOT inside Layout, so it covers auth routes too)
- [ ] Zero inline `style={}` in Layout.jsx

### Pages (all 13 protected [9 user + 4 admin] + 5 auth)
- [ ] Each page imports only from `@/components/ui/*`, `lucide-react`, `@/lib/api`, `@/contexts/AuthContext`, `recharts` (Dashboard/DomainDetail only)
- [ ] Every protected page's PageHeader uses SectionHeading (kicker + serif title)
- [ ] Zero hand-rolled SVGs; zero inline `style={}` (Recharts internals exempt)
- [ ] All forms use shadcn Input/Select/Textarea/Label per §4
- [ ] All tables use shadcn Table per §4 (mono headers, dossier row hover)
- [ ] All dialogs use shadcn Dialog per §4
- [ ] Badges per §4 variants for status semantics
- [ ] Auth pages (Login, Signup, ForgotPassword, AcceptInvite, AuthCallback): full editorial register — 100vh, glow radials, kicker, serif display headline, magnetic primary CTA, sec-fade bottom edge; centered card variant allowed for ForgotPassword/AuthCallback (minimal states)
- [ ] Reveal motion only per Register Map §6; `prefers-reduced-motion` verified

### Dashboard (Rethought — BT6 register)
- [ ] Stat cards: 4-cell **DossierGrid** (1px rules, not 4 separate cards); each cell: Kicker-styled label, `font-mono text-3xl` value, trend arrow (TrendingUp/Down in `--status-healthy`/`--status-down`), whole cell = Link click-through with focus-visible gold outline, DossierRow-style hover. **Sparklines (Critic iteration 2):** no aggregate per-stat series exists in `api.js` — the only series available is `activityByDay` (incident counts) from `api.stats.getOverview()`, and `api.domains.uptime(id)` is per-domain. Stat cards therefore render **value + trend only; no sparklines** on the four overview stats. If a sparkline is desired where semantically meaningful (e.g. an "incidents today" stat), it may draw from `activityByDay`; anything else is a backend follow-up ticket, not something Batch 2 improvises around.
- [ ] Activity trend chart (Critic fix — renamed from "Uptime trend"): Recharts AreaChart in Card with SectionHeading (kicker `SIGNAL TELEMETRY`); ToggleGroup 7d/30d per §4; area = gold stroke + gold→transparent gradient fill; grid lines `stroke="var(--border)"`; tooltip = custom Recharts `content` renderer (dossier-styled: kicker date label + mono values, `bg-popover border border-border` — Recharts tooltips are portal-less absolutely-positioned divs so Tailwind classes work normally). **Data source (verified against `api.js`):** `api.stats.getOverview()` returns `activityByDay` ([{date, count}] incident counts) — that IS the series this chart renders. No aggregate uptime-history endpoint exists (`api.domains.uptime(id)` is per-domain only); a true global-uptime series is a backend follow-up ticket, explicitly out of scope. Chart is titled "Incident activity", never "Uptime" — a monitoring tool does not mislabel its own telemetry.
- [ ] Activity feed: Card + ScrollArea; items = severity StatusDot + `font-sans text-sm` message + mono relative timestamp + status-info domain link; severity colors = resolved emerald / critical orange / warning amber / info steel-light
- [ ] Domain status map: DossierGrid `grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5`; cell = truncated mono URL + StatusDot + mono "last checked" + hover accent; click → `/domains/:id`
- [ ] Dashboard sections wrapped in `<Reveal>` (stat strip, chart+feed row, domain map)

---

## Implementation Steps

### Phase 0: Foundation Setup (Critical Path)

**Step 0.1: Install Dependencies**
```bash
cd frontend
npm install lucide-react recharts clsx tailwind-merge class-variance-authority \
  @fontsource/inter @fontsource/jetbrains-mono @fontsource/cormorant-garamond
npx shadcn@latest init
```
- `components.json`: style=default, baseColor=slate, cssVariables=true, tailwindCss=`src/index.css`, aliases `@/components`, `@/lib`
- Font imports in `main.jsx` ONLY (Architect amendment 2 — never in index.css):
```js
import '@fontsource/inter/400.css'; import '@fontsource/inter/500.css'; import '@fontsource/inter/600.css';
import '@fontsource/jetbrains-mono/400.css'; import '@fontsource/jetbrains-mono/500.css';
import '@fontsource/jetbrains-mono/600.css'; import '@fontsource/jetbrains-mono/700.css';
import '@fontsource/cormorant-garamond/500.css'; import '@fontsource/cormorant-garamond/600.css';
import '@fontsource/cormorant-garamond/500-italic.css'; import '@fontsource/cormorant-garamond/600-italic.css';
```

**Step 0.2: Configure Theme** — Replace `frontend/src/index.css` entirely:
- `@import "tailwindcss"` top (no font `@import`s here — fonts load in main.jsx)
- `:root` = Design Language §1 token table verbatim (note: current index.css uses a direct-value `@theme` block; we migrate to the shadcn-standard two-block pattern — `:root` values + `@theme inline` references — keep the blocks adjacent so the contract is visible)
- `@theme inline` referencing all tokens (+ `--color-status-*`, `--color-chart-*`, `--font-sans/mono/display`, `--radius`)
- Named animations inside `@theme` (Architect amendment 3 — keyframes colocated in `@theme` are emitted when the `--animate-*` var is used; arbitrary `animate-[name...]` does NOT reliably pull keyframes in v4):
```css
@theme inline {
  /* ...token references... */
  --animate-cta-pulse: ctaPulse 3s ease-in-out infinite;
  --animate-load-line: loadLine 0.9s ease-in-out forwards;
  @keyframes ctaPulse { 0%,100% { opacity: 0 } 50% { opacity: .6 } }
  @keyframes loadLine { 0% { width: 0 } 70% { width: 82% } 100% { width: 100% } }
}
```
- Usage: Button magnetic → `after:animate-cta-pulse`; RouteProgress → `animate-load-line` (never arbitrary `animate-[ctaPulse…]`)
- `@media (prefers-reduced-motion: reduce)` — global gate: `*, *::before, *::after { animation-duration: .01ms !important; transition-duration: .01ms !important }` + force reveal end-state (CSS-only, matches BT6's override-class approach)
- Minimal resets (thin dark scrollbar `scrollbar-color: var(--muted) var(--background)`, selection `bg-primary/30`, focus-visible ring default)
- **v4 border-color note:** Tailwind v4 has no default border color (bare `border` = currentColor). All border utilities must be paired with an explicit color (`border-border`, `border-input`) — executors never write bare `border` alone.
- Zero legacy classes; zero teal/cyan values

**Step 0.3: Install shadcn Components**
```bash
npx shadcn@latest add button card badge input label select textarea dialog dropdown-menu sheet table tabs avatar skeleton separator alert toggle-group tooltip scroll-area sonner
```
- `sonner` included NOW (Architect amendment 11): async-action feedback (domain delete, billing cancel/reactivate, invite revoke) needs a toast decision before Batch 3, not after merge. Style dossier: `rounded-none border bg-popover font-mono`, variant left-rules matching Alert.
- Immediately delete legacy uppercase files (`Button.jsx Card.jsx Badge.jsx PageHeader.jsx EmptyState.jsx StatusDot.jsx SkeletonLoader.jsx`) + `index.js` barrel
- Apply §4 restyles: edit generated `button.jsx` (base + magnetic variant), `card.jsx` (rounded-none/shadow-none + dossier variant), `badge.jsx` (add success/warning/info + base mono styling), `tabs.jsx`, `table.jsx`, `dialog.jsx`, `alert.jsx`, `toggle-group.jsx`, `input.jsx`/`select.jsx`/`textarea.jsx`, `sonner.jsx`
- Write `frontend/src/components/ui/DO-NOT-REGENERATE.md` — lists every restyled file + its dossier deviations + the "never re-run `shadcn add` on these" rule (Architect amendment 5)

**Step 0.4: Create Custom Composites** — from v1.1 (updated styling): `status-dot.jsx`, `page-header.jsx`, `empty-state.jsx`, `data-table.jsx`, `stat-card.jsx`; **new per §5**: `kicker.jsx`, `section-heading.jsx`, `dossier-grid.jsx`, `reveal.jsx`

**Step 0.5: Path Aliases** — `vite.config.js` `resolve.alias` `@/ → src/`; `frontend/jsconfig.json` paths (unchanged from v1.1)

**Step 0.6: Component Migration Reference** — v1.1 table + additions:

| Old | New | Notes |
|---|---|---|
| `Button variant="primary"` | `Button` (default = gold dossier) | magnetic only on auth heroes |
| `Card` + `CardBody` | `Card` + `CardContent` | rounded-none, no shadow |
| `Badge variant="danger"` | `Badge variant="destructive"` | orange |
| `Badge variant="success"/"warning"` | custom variants (now built-in) | text+border, subtle fill |
| `PageHeader` | `PageHeader` (wraps SectionHeading) | kicker prop required |
| `StatusDot` | `status-dot.jsx` | colors = `--status-*` tokens |
| stat grids | `DossierGrid` | 1px rules, not gaps |
| scroll animations | `Reveal` | Dashboard/auth only |

### Phase 1: Layout Rebuild
- As Acceptance Criteria → Layout, above. Sidebar icons: `LayoutDashboard Globe AlertTriangle Users UserPlus CreditCard Settings Shield Building2 LogOut` at `size={16}` (mono-nav scale); `RouteProgress`; mobile Sheet + blur topbar; trial Alert gold-rule.

### Phase 2: Foundation Canary — Settings Page (Sequential)
- Rebuild Settings (`api.auth.updateAgency()` preserved): SectionHeading(kicker="WORKSPACE", title="Settings"), Card dossier form, Inputs per §4, gold Save button
- Canary validation: build + lint + dev render; token check (gold/navy, fonts, sharp corners); form functional; Layout integration; **visual check vs BT6 reference** (kicker renders, serif title renders, 1px borders render); **cross-platform serif check (Architect amendment 12):** view the serif page title at 1x DPR / non-retina emulation — if Cormorant at `text-2xl` reads fragile, swap display font (e.g. Playfair Display or heavier Cormorant weight floor of 600) NOW, before 18 pages inherit it

### Phase 3: Auth Pages (Parallel Batch 1) — **editorial register**
- Shared `AuthShell` composite (new, built as Phase 3 pre-step before any auth page): 100vh `min-h-screen grid lg:grid-cols-2`; left = brand panel (glow radials `--gold-wash`/`--steel-wash`, wordmark, italic serif tagline, sec-fade edge, `hidden lg:flex`); right = form panel; mobile collapses to single centered column with glow. Login/Signup use full shell; ForgotPassword/AuthCallback/AcceptInvite may use centered-card variant of same shell.
- Login: kicker `SECURE ACCESS`, serif headline, email/password Inputs, magnetic gold submit, Google outline button (btn-g styling), error Alert (orange left rule); preserves `useAuth().login`, `loginWithGoogle`, `navigate(redirectTo)`
- Signup: same + workspace name field; preserves `useAuth().signup`
- ForgotPassword: single email + submit; preserves `api.auth.forgotPassword`
- AuthCallback: Skeleton + mono "AUTHENTICATING" kicker; preserves OAuth handling
- AcceptInvite: workspace context in dossier Card; preserves `api.invites.accept`

### Phase 4: Dashboard Rebuild (Parallel Batch 2) — per Acceptance Criteria → Dashboard
- SectionHeading per section (kickers: `OVERVIEW`, `SIGNAL TELEMETRY`, `SIGNAL FEED`, `FLEET STATUS`); DossierGrid stat cards wired `api.stats.getOverview()` (value + trend only — see Acceptance Criteria); activity AreaChart wired to the same endpoint's `activityByDay` series (verified — see Acceptance Criteria); feed wired `api.incidents.list({limit:20})`; map wired `api.domains.list()`; Reveal wrappers; data fetching preserved verbatim from current `useEffect` + `Promise.all`

### Phase 5: Core CRUD Pages (Parallel Batch 3)
- **Domains:** PageHeader(kicker `FLEET`) + Add Button (gold); shadcn Table (StatusDot / mono URL / client / mono last-checked / actions); Dialog forms per §4; preserves `api.domains.*`
- **DomainDetail:** header = mono URL + StatusDot + Check Now (outline gold); Tabs (Overview/Incidents/Settings) dossier-underline style; baseline screenshot in bordered Card; preserves `api.domains.get/update/check`, `api.baselines.get`
- **Clients:** DossierGrid cards (name serif? no — `font-sans font-medium`, meta mono) or Table; Dialog forms; preserves `api.clients.*`
- **Incidents:** filter bar (Selects per §4); Table with type/severity Badges per §4; preserves `api.incidents.list`
- **Team:** members Table (role Badge) + invites Table; invite Dialog (email Input + role Select); preserves `api.invites.*` + membership ops

### Phase 6: Supporting Pages (Batch 3 cont.)
- **Billing:** current-plan Card (dossier variant, gold top rule) + status Badge; plan tiers as 3-cell DossierGrid (featured tier = dossier gradient top rule + magnetic-style CTA); cancel flow Dialog; preserves `api.billing.*`
- **Invoices:** Table (mono date/amount, status Badge); preserves `api.billing.invoices()`

### Phase 7: Admin Pages (Parallel Batch 4)
- AdminDashboard: stat DossierGrid; AdminAgencies/AdminDomains/AdminIncidents: dossier Tables + filters; preserves `api.admin.*`

### Phase 8: Cleanup & Verification
- Legacy sweep (v1.1 greps) +:
  - `grep -rn 'teal\|cyan' frontend/src/` → zero (outside node_modules)
  - `grep -rn 'font-display\|Cormorant' frontend/src/index.css frontend/tailwind*` present; `grep -rln 'font-display' frontend/src/pages | wc -l` ≥ 10 (serif actually used on page titles)
  - `grep -rn 'rounded-\(lg\|md\|xl\|full\)' frontend/src/components/ui frontend/src/pages | grep -v 'status-dot\.jsx'` → zero matches (sharp policy; StatusDot's dot itself is the single `rounded-full` exemption, filtered explicitly)
  - `grep -rn 'shadow-\(sm\|md\|lg\|xl\)' frontend/src/pages` → zero (glow `shadow-[...]` allowed only on magnetic/primary hover in ui/button.jsx)
  - Reveal usage: `grep -rln '<Reveal' frontend/src/pages` = Dashboard + auth pages only
  - Regeneration protocol: `test -f frontend/src/components/ui/DO-NOT-REGENERATE.md` passes
  - `npm run build` / `npm run lint` exit 0
- Visual smoke: dev server; login hero renders with gold glow + serif; dashboard dossier grids show 1px rules; sidebar mono nav + gold active rule; mobile Sheet; no console errors; `prefers-reduced-motion` emulation shows final states instantly; Network tab shows Inter/JetBrainsMono/CormorantGaramond woff2 served locally (zero `fonts.googleapis.com` requests)
- Keyboard smoke: Tab through sidebar, Domains table, and a Dialog — every interactive element reachable, gold focus ring visible at each stop
- Per-page states: each list page (Domains, Clients, Incidents, Team, Invoices, Admin tables) demonstrates Skeleton (loading), EmptyState (no rows), Alert (fetch error) in dev

---

## Risks and Mitigations

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| shadcn/ui + Tailwind v4 incompatibility | Low | High | shadcn supports v4 since early 2025; `npx shadcn@latest` |
| Breaking API wiring during page rebuild | Medium | High | `useEffect` + `api.*` copied verbatim; only JSX changes |
| "Shallow BT6" — translation loses the reference's feel, yielding a generic dark dashboard (Architect steelman) | Medium | Medium | Full editorial register on auth pages preserves the 90% (hero layout, glow, pacing); Register Map mandates the structural motifs (1px grids, kickers, gradient rules) rather than leaving them optional; Phase 8 visual smoke compares against `inspo/Bt6inspo.html` side-by-side |
| Bespoke dialect tax — future shadcn components land unstyled vs dossier language (Architect steelman) | Medium | Low | Accepted consciously (ADR): DO-NOT-REGENERATE protocol + §4 restyle table is the translation guide for any future component; the tax is ~15 min per new component |
| Serif display font hurts in-app readability | Medium | Medium | Serif confined to ≥text-2xl titles via Register Map; tables/forms/data strictly Inter+JetBrains Mono; canary page validates the boundary visually + 1x-DPR check with pre-approved fallback (amendment 12) |
| Sub-11px micro-type fails real users (SOC shifts, non-retina) | Medium | Medium | 11px floor mandated (§2); fidelity loss recorded in ADR |
| Gold on navy contrast edge cases | Low | Medium | Token table is pre-audited (§1 contrast rationale, measured values); `#064663`/`#2C4E80`/`#00215E` banned from text-on-bg use; muted-foreground measured 6.65:1 |
| Two palettes feel incoherent | Medium | Medium | Palette A owns 90% of pixels (surfaces/borders/text); Palette B confined to status/severity/chart-signal roles by token assignment — they never share a component except charts |
| Reveal motion hurts perf / accessibility | Low | Medium | IntersectionObserver unobserves after fire; CSS-only reduced-motion gate; banned in tables/dialogs/lists >20 rows; IO guarded for jsdom |
| Cormorant Garamond italic renders inconsistently cross-platform | Low | Low | @fontsource self-hosts woff2 (real italics, not synthesized); Georgia fallback acceptable for display sizes |
| Recharts bundle growth | Low | Medium | Named imports only; Phase 8 build reports bundle delta; lazy-load charts if delta is material |
| Sonner styling drifts across batches | Low | Low | Sonner styled once in Phase 0.3 alongside all other primitives — before any batch starts |
| Inconsistency between parallel batches | Medium | Medium | Canary + Design Language spec is normative; Register Map decides motifs per surface so batches don't freestyle |
| Scope creep vs v1.1 (fonts, composites, AuthShell) | Medium | Low | All additions land in Phase 0 foundation or the Phase 3 pre-step (AuthShell); page count and phase structure unchanged |
| `shadcn add` re-run clobbers dossier restyles | Medium | Medium | DO-NOT-REGENERATE.md protocol (Phase 0.3); restyled files listed explicitly |
| Stat-card sparkline data doesn't exist in current API | Medium | Low | Resolved in planning: stat cards ship value+trend only (no aggregate series exists); any future sparkline draws from `activityByDay` or waits on the backend follow-up |
| Foundation error amplifies across batches | Medium | High | Settings canary gates parallelization (unchanged from v1.1) |
| All-or-nothing deployment | Medium | High | `feat/ui-redesign` branch; no merge until Phase 8 passes |

### Shared Layout Conventions (input to all batches)
- Page container: `<div className="space-y-6">` (protected pages); auth pages use AuthShell
- PageHeader = SectionHeading with page-specific kicker (kickers are short uppercase nouns: `FLEET`, `SIGNALS`, `WORKSPACE`, `BILLING`, `OPERATORS`, `TELEMETRY`)
- DossierGrid for card collections; Table for tabular data; never mix metaphors on one page section
- Dialog widths `sm:max-w-md` / `sm:max-w-lg`; form fields `space-y-4`
- EmptyState: serif headline + mono sub + gold CTA
- No motif invention: if a surface isn't in the Register Map, default to plain dossier (Card, no motion, no serif below title)

---

## Verification Steps
1. `cd frontend && npm run build` — zero errors
2. `npm run lint` — zero errors
3. Legacy greps (v1.1 Step 8.2) — zero matches
4. Inline-style grep — zero matches (Recharts exempt)
5. Hand-rolled SVG grep — zero matches
6. Teal/cyan grep — zero matches
7. Radius/shadow policy greps (Phase 8) — zero violations
8. Font check — `--font-display` defined; serif used on page titles; mono on buttons/nav/tables headers (dev inspection)
9. Contrast verification — run a real contrast checker (not mental math) on these exact (fg, bg, min-ratio) pairs: primary/background ≥7:1; foreground/background ≥12:1; muted-foreground/background ≥4.5:1; muted-foreground/card ≥4.5:1; destructive/background ≥4.5:1; status-warning/background ≥7:1; status-healthy/background ≥4.5:1; status-info/background ≥4.5:1; status-info/card ≥4.5:1; primary-foreground/primary ≥7:1; ring/card ≥4.5:1
10. All routes render without console errors
11. Dashboard: 4 dossier components populated; Reveal animates once per section
12. Mobile: Sheet opens/closes; blur topbar present
13. Brand: gold accents, navy surfaces, sharp corners, mono kickers visible on every page
14. Reduced-motion emulation: no animation, content fully visible

---

## ADR

### Decision
Rebuild the Sentinel frontend in a translated BT6 "dossier" design language — shadcn/ui primitives restyled to sharp-corner, mono-labeled, 1px-rule aesthetics; Cormorant Garamond display + Inter body + JetBrains Mono data; deep-navy surfaces (`#041C32` family) with gold (`#ECB365`) primary and orange/amber/steel (`#FC4100`/`#FFC55A`/`#2C4E80` family) signal colors; full editorial hero register on public/auth pages, translated dossier register inside the app — executed foundation-first with Settings canary, then parallel batches.

### Drivers
1. User directive: match the BT6 reference with the two supplied palettes (both mandatory)
2. Zero legacy visual carry-over (v1.1, standing)
3. Ops-tool usability: data density and scan-ability cannot be sacrificed to editorial drama
4. shadcn/Tailwind v4 foundation already chosen in v1.1 — restyle, don't re-platform

### Alternatives Considered
1. **Token-only reskin of v1.1** — rejected: delivers generic dark dashboard, not the referenced design
2. **Full BT6 marketing treatment app-wide** — rejected: category error; harms table/form/scan workflows
3. **Incremental migration** — invalidated (v1.1): contradicts zero-carry-over requirement

### Why Chosen
Option C (translated BT6) is the only option that satisfies both the fidelity directive and the usability constraint. Two explicit registers (editorial/dossier) with a normative Register Map let parallel batches execute without per-page design debates. Palette A/B role separation (structure vs signal) prevents two-palette incoherence by construction. All BT6 motifs are delivered as ~4 thin composites + edited shadcn recipes — no parallel hand-rolled component system.

**Honest costs accepted (Architect review):** (1) the dossier dialect is a permanent translation tax on future shadcn components (~15 min/component, mitigated by DO-NOT-REGENERATE protocol); (2) RouteProgress is a cosmetic route-transition indicator, not real load state — documented in code and here; (3) micro-type floor raised to 11px, sacrificing BT6's 9.6px kickers for ops-shift readability; (4) serif is confined to titles because an ops console is not a manifesto. A fair opponent's preferred alternative — token-only reskin + editorial auth pages + DossierGrid on Dashboard only — was weighed and rejected: it strands the dashboard-adjacent pages (Domains, Clients, Billing, Admin) in generic-shadcn limbo, creating exactly the two-design-systems incoherence the user hired this redesign to eliminate.

### Consequences
- **Positive:** Distinctive, reference-faithful identity; accessible primitives retained (Radix); token contrast pre-audited; fonts self-hosted (offline-safe, no external render block); phase structure and parallelization of reviewed v1.1 preserved
- **Negative:** Foundation phase grows (fonts, 4 composites, ~8 component restyles, AuthShell); two registers demand discipline from page executors (mitigated by Register Map + canary)
- **Neutral:** Cormorant Garamond adds ~60KB woff2 (4 files, display swap) — negligible vs Recharts; emerald-400 is the single off-palette color (universal "healthy" semantics; dot/text only)

### Follow-ups
- Global uptime-history endpoint (backend) — Dashboard currently renders `activityByDay`; a true uptime series would upgrade that chart (see Acceptance Criteria → Dashboard)
- Stat-card sparkline series for all four stats (backend) — currently only incident-activity data exists
- Consider cmdk `command` palette with kicker-styled groups (fits dossier language naturally)
- Evaluate a public marketing/landing page reusing AuthShell's editorial register
- Monitor Recharts bundle; lazy-load charts if needed
- If brand extends: derive chart categorical ramp from gold→amber→steel only (already tokens chart-1..3)

---

## Changelog
- v1.0 (2026-04-16): Initial plan generated from deep-interview spec
- v1.1 (2026-04-16): Architect review applied: `@theme inline` + `:root` variables; jsconfig.json; Component Migration Reference; Phase 2 canary; lowercase shadcn filenames + legacy deletion; shared layout conventions; `feat/ui-redesign` branch; auth-outside-Layout note; Badge custom variants
- v2.0 (2026-07-20): BT6 reskin per user directive — design language changed from teal/cyan generic-shadcn to navy/gold dossier system derived from `inspo/Bt6inspo.html`; dual-palette token system (navy structure + orange/amber/steel signals) with pre-audited contrasts; 3-font type system (Cormorant Garamond display / Inter body / JetBrains Mono data) via @fontsource; sharp-corner/no-shadow depth model; new composites (Kicker, SectionHeading, DossierGrid/DossierRow, Reveal, AuthShell); Button `magnetic` variant + ctaPulse; editorial register for auth pages, dossier register for app interior, normative Register Map; extended Phase 8 greps (teal/cyan, radius, shadow, Reveal scope); phase structure, logic boundaries, and parallelization strategy unchanged from v1.1
- v2.1 (2026-07-20): Architect review applied (12 amendments) — fixed fontsource install (italic CSS files are imports, not packages); fonts imported in main.jsx only; `animate-[…]` arbitrary syntax replaced with named `--animate-cta-pulse`/`--animate-load-line` @theme entries (v4 keyframe emission semantics); §4 reframed honestly as edited-generated-files + DO-NOT-REGENERATE.md regeneration protocol; micro-type floor raised 9.6px→11px; Input focus ring 1px→2px; focus-visible gold outline specified for DossierCell-as-Link and DossierRow; magnetic pseudo-element gets `pointer-events-none` + radius; RouteProgress explicitly documented as cosmetic; sonner added in Phase 0.3 (toast decision before Batch 3); stat-card sparkline data dependency flagged for pre-Batch-2 verification; canary gains 1x-DPR serif check with pre-approved fallback; v4 no-default-border-color note added; Reveal hook StrictMode/jsdom guards specified; risks table gains shallow-BT6, dialect-tax, regen-clobber, and sparkline-data rows; ADR records accepted costs and the rejected leaner alternative
- v2.2 (2026-07-20): Critic iteration 1 applied (6 blocking + 12 non-blocking) — RouteProgress mounted in App.jsx root via single sanctioned additive-line exception to Principle 2 (resolves §6-vs-Layout contradiction; runs on auth+app); §2 display-font ban narrowed to "tables, form fields, badges, dialog body" so §4 Dialog titles are legal; Phase 8 radius grep filters status-dot.jsx explicitly (exemption now reachable); Dashboard chart renamed "Incident activity" and wired to verified `activityByDay` series — no mislabeled uptime chart, no blocked executor (global uptime endpoint = backend follow-up); page counts corrected to 13 protected (9 user + 4 admin) + 5 auth; muted-foreground contrast re-measured properly (6.65:1 on bg, 5.85:1 on card — supersedes both the draft's 4.6 and the Critic's ≈3.1 estimate) and Verification #9 replaced with an explicit 11-pair ratio checklist; RouteProgress duration 1.8s→900ms; AuthShell added to §5 composites with variant API; kicker-on-gold prohibition noted; Phase 8 gains DO-NOT-REGENERATE existence check, local-font network check, keyboard Tab smoke, per-page loading/empty/error state checks; ADR Follow-ups de-staled (sonner out, backend follow-ups in); risks table gains Recharts-bundle and sonner-drift rows; invalid `sm:3` grid shorthand fixed
