# Design: Marketing Landing Page

**Created:** 2026-07-26
**Branch:** `feat/ui-redesign`
**Status:** Approved (brainstorming) — pending spec review

---

## Problem

Visiting the root URL `/` currently redirects to `/dashboard`, which sits behind
`ProtectedRoute`. Any logged-out visitor is therefore bounced straight to
`/login`. The site has no public face — a prospective agency lands on a bare
login form instead of learning what Sentinel does.

The existing CLAUDE.md redesign ADR already lists this exact work as a
follow-up: *"a public marketing/landing page reusing AuthShell's editorial
register."*

## Goal

Add a public marketing landing page at `/` that:

- Introduces Sentinel (defacement / uptime / SSL monitoring for agencies).
- Drives sign-ups via clear CTAs.
- Reuses the established "dossier" design language (editorial register).
- Adapts its nav CTA to auth state (logged-in users see "Go to dashboard").
- Touches no business logic.

## Non-Goals

- No live pricing API call on the public page (prices are static labels).
- No new public pages (About, Docs) — not building a `MarketingLayout` yet.
- No refactor of the shipped `AuthShell` / auth pages (glow recipe is copied,
  not abstracted — YAGNI).
- No changes to `AuthContext`, `api.js`, `supabase.js`, `ProtectedRoute`,
  `Layout`, or any existing page component.

---

## Decisions (from brainstorming)

| Question | Decision |
|---|---|
| Homepage type | Marketing landing page |
| Logged-in visitor at `/` | Show the page; swap nav CTA to "Go to dashboard" |
| Sections | Hero, Features grid, How it works, Pricing teaser |
| Copy source | Real product facts already in the codebase; static prices |
| Approach | Option A — single Landing page + public route, sections split into files |

---

## Architecture

### Routing (`App.jsx` — the only logic-boundary touch)

- Add `Landing` to the **public** route group (outside `ProtectedRoute` and
  outside `Layout`, like the auth pages).
- Change `/` from `<Navigate to="/dashboard" replace />` to `<Landing />`.
  - The index redirect currently nested under the protected `Layout` route is
    removed.
  - `/dashboard` remains protected and directly reachable.
  - The catch-all `<Route path="*">` still points at `/dashboard` (unknown
    paths behave exactly as today: logged-out → login).

```jsx
// Public routes
<Route path="/" element={<Landing />} />   // was: Navigate to /dashboard
<Route path="/login" element={<Login />} />
// ...other auth routes unchanged...
```

### File structure (new)

```
frontend/src/pages/landing/
  Landing.jsx            — page shell: composes nav + sections + footer, owns
                           the glow/fade background wrapper
  LandingNav.jsx         — fixed top bar (backdrop-blur), logo + auth-aware CTA
  HeroSection.jsx        — full-viewport editorial hero
  FeaturesSection.jsx    — dossier grid of capabilities
  HowItWorksSection.jsx  — 3-step explainer
  PricingSection.jsx     — 3-tier static teaser
  LandingFooter.jsx      — minimal footer
```

Rationale for splitting: keeps each unit focused and independently readable
(per CLAUDE.md isolation preference); avoids one ~300-line file.

### Imports allowed per file

Only: `@/components/ui/*`, `lucide-react`, `react-router-dom`,
`@/contexts/AuthContext`, `@/lib/utils` (`cn`). No new npm dependencies.

---

## Components

### LandingNav

- Fixed top bar, `nav.sc` recipe:
  `backdrop-blur-xl backdrop-saturate-[1.2] bg-background/94 border-b border-border`,
  `z-40`.
- Left: BrandMark (Shield icon + "SENTINEL" mono wordmark + italic serif
  tagline) — same visual as `AuthShell`'s BrandMark. A local copy or a small
  shared `BrandMark` is acceptable; do NOT modify `auth-shell.jsx`.
- Right: auth-aware CTA via `useAuth()`:
  - `loading` → render nav with no auth buttons (prevents wrong-CTA flash).
  - Logged out → `Sign in` (outline/ghost → `/login`) + `Start free`
    (gold `Button` → `/signup`).
  - Logged in → `Go to dashboard` (gold `Button` → `/dashboard`).
- Reading `user`/`loading` is a pure read — no logic-boundary violation.

### Landing (shell)

- Wraps everything in the editorial background: copy the `glowBg` and `secFade`
  Tailwind recipes from `auth-shell.jsx` (radial gold/steel washes + bottom
  fade). Do not import private internals; the recipes are plain class strings.
- Renders: `<LandingNav />` then `<main>` with the four `<section>` blocks,
  then `<LandingFooter />`.
- Provides top padding so content clears the fixed nav.

### HeroSection

- Full-viewport (`min-h-[…]`) editorial layout.
- `Kicker` "Defacement watch" → serif display headline (reuse Login's line:
  *"Your clients' sites, under constant watch."*) → muted sub-paragraph.
- Two CTAs:
  - Primary (magnetic gold): "Start free" (logged out) / "Go to dashboard"
    (logged in).
  - Secondary (outline): "See how it works" — anchor-scrolls to the How It
    Works section (`href="#how-it-works"`).
- Wrapped in `<Reveal>` for staggered entrance.

### FeaturesSection

- `SectionHeading` (kicker "Capabilities") + `DossierGrid` of 4 cells.
- Each cell: Lucide icon + mono label + one-line description. Real product
  facts:
  - **Defacement detection** — content-change detection against a baseline.
  - **Uptime monitoring** — continuous availability checks.
  - **SSL certificate tracking** — expiry and validity warnings.
  - **Multi-client management** — organize domains per client.

### HowItWorksSection

- `id="how-it-works"` (hero anchor target).
- `SectionHeading` (kicker "Workflow") + 3 numbered dossier cells:
  - **01** Add your domains.
  - **02** Sentinel checks them automatically (30s–5min depending on plan).
  - **03** Get instant alerts on defacement, downtime, or SSL expiry.

### PricingSection

- `SectionHeading` (kicker "Plans") + 3-cell `DossierGrid`.
- Data mirrors the real `PLAN_FEATURES` from `Billing.jsx` (duplicated as a
  local const — do NOT import from the protected page):
  - **Starter** — up to 10 domains, 5-min checks, uptime + defacement, SSL.
  - **Professional** (featured, gold top rule) — up to 50 domains, 1-min
    checks, + WhatsApp alerts, + weekly PDF reports.
  - **Enterprise** — up to 200 domains, 30-sec checks, + priority support.
- Prices: **static labels only** (e.g. "Starts free" / plan name), no
  `api.billing.plans()` call on the public page.
- Each tier CTA → `/signup`. A small "See full pricing" link → `/billing`
  (reachable after signup).

### LandingFooter

- Minimal: BrandMark/wordmark, one-line tagline, © line, links to Sign in /
  Sign up.

---

## Data Flow

- No network calls. All content is static in the section components.
- Only dynamic input: `useAuth()` → `{ user, loading }` for nav + hero CTA
  selection. Read-only.

## Motion & Accessibility

- `<Reveal>` used on Hero and section headings only (per Register Map);
  `prefers-reduced-motion` already forces final state globally via `index.css`.
- All CTAs are real `<Button>` / `<Link>` elements with the existing gold
  focus-visible rings.
- Semantic `<section>` blocks; single `<h1>` in Hero, `<h2>` per section
  (heading hierarchy).
- Anchor scroll ("See how it works") uses in-page `#how-it-works`.

## Error Handling

- None required — the page is static and makes no requests. `useAuth()`'s
  `loading` state is handled by rendering a neutral nav.

## Testing / Verification

- `cd frontend && npm run build` — zero errors.
- `npm run lint` — zero errors.
- Manual dev-server smoke:
  - Logged out: `/` shows landing; nav shows Sign in + Start free; CTAs route
    correctly; "See how it works" scrolls.
  - Logged in: `/` shows landing; nav + hero show "Go to dashboard".
  - `/dashboard` still protected; `/login`, `/signup` unchanged.
  - `prefers-reduced-motion` emulation → content visible, no animation.
  - Mobile width: nav + sections responsive, no horizontal scroll.
- Style-policy greps (per CLAUDE.md Phase 8) stay green for new files: no
  `rounded-(lg|md|xl|full)` outside status-dot, no inline `style={}`, no
  teal/cyan, no emoji icons.

## Risks & Mitigations

| Risk | Mitigation |
|---|---|
| Touching `App.jsx` routing breaks guards | Only the public `/` element changes + one added public route; protected tree and catch-all untouched; verified by smoke test |
| Duplicating glow/pricing data drifts from source | Accepted (YAGNI over premature abstraction); values are static marketing copy, low churn; noted here as the single source for the landing copy |
| Wrong-CTA flash before auth resolves | Nav renders no auth buttons while `loading` |
| `Landing.jsx` grows large | Sections split into separate files under `pages/landing/` |
