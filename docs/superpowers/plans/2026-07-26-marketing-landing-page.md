# Marketing Landing Page Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a public marketing landing page at `/` that introduces Sentinel, drives sign-ups, reuses the dossier editorial register, and adapts its nav CTA to auth state.

**Architecture:** A single `Landing` page (rendered outside `ProtectedRoute` and `Layout`, like the auth pages) composes a fixed top nav, four content sections, and a footer — each as its own file under `frontend/src/pages/landing/`. Content is static (real product facts); the only dynamic input is `useAuth()` for auth-aware CTAs. The sole logic-boundary change is swapping the `/` route element in `App.jsx`.

**Tech Stack:** React 19, react-router-dom 7, Tailwind v4, existing dossier UI primitives (`Kicker`, `SectionHeading`, `DossierGrid`/`DossierCell`, `Reveal`, `Button`), `lucide-react` 1.25, `cn()` from `@/lib/utils`.

## Global Constraints

- **No new npm dependencies.** Use only what `frontend/package.json` already has.
- **No test framework exists.** Verification per task = `cd frontend && npm run build` (exit 0) + `npm run lint` (exit 0) + the task's stated manual/grep check. Do NOT add vitest/jest/etc.
- **Logic boundary is sacred.** Do NOT modify `AuthContext.jsx`, `lib/api.js`, `lib/supabase.js`, `ProtectedRoute.jsx`, or `Layout.jsx`. The ONLY change to `App.jsx` is the public-route additions in Task 8.
- **Do NOT modify `auth-shell.jsx`** — copy its `glowBg`/`secFade` class strings and BrandMark, don't import private internals or edit the file.
- **Dossier style rules (from CLAUDE.md):** sharp corners only — no `rounded-(lg|md|xl|full)` (StatusDot is the only exemption, not used here); no inline `style={}`; no drop shadows except the existing gold-glow on Button hover; no `teal`/`cyan`; SVG icons from `lucide-react` only, never emoji; borders always paired with an explicit color (`border-border`, never bare `border`).
- **Typography:** `font-mono` (JetBrains Mono) for kickers/labels/buttons; `font-display` (Cormorant) only at `text-2xl`+ for headlines; `font-sans` (Inter) for body. 11px micro-type floor = `text-[0.6875rem]`.
- **Imports allowed in new files:** `@/components/ui/*`, `lucide-react`, `react-router-dom`, `@/contexts/AuthContext`, `@/lib/utils`.
- **Motion:** `<Reveal>` on Hero + section headings only; global `prefers-reduced-motion` gate already handles reduced motion in `index.css`.

## Reference: existing primitive APIs (verbatim signatures)

```jsx
// @/components/ui/kicker
<Kicker rule={true}>LABEL</Kicker>                       // mono gold label + hairline rule; rule=false drops the rule

// @/components/ui/section-heading
<SectionHeading kicker="PLANS" title="…" sub="…" titleClassName="" />  // kicker → serif h1 → muted p

// @/components/ui/dossier-grid
<DossierGrid cols="sm:grid-cols-2 lg:grid-cols-4">…</DossierGrid>       // default cols if omitted: sm:grid-cols-2 lg:grid-cols-4
<DossierCell to="/path">…</DossierCell>                  // to → renders <Link>, adds focus ring; omit → <div>

// @/components/ui/reveal
<Reveal delay={0}>…</Reveal>                             // IntersectionObserver fade-up; delay in ms

// @/components/ui/button
<Button variant="default|magnetic|outline|secondary|ghost|link|destructive" size="default|sm|lg|icon" asChild />
// asChild lets a <Link> inherit button styling: <Button asChild><Link to="…">…</Link></Button>

// @/contexts/AuthContext
const { user, loading } = useAuth();  // user: object|null. Note: AuthProvider renders {!loading && children},
                                      // so by the time Landing mounts, loading is already false.
```

---

### Task 1: Shared landing helpers (BrandMark + background recipes)

Create the pieces every section reuses, so no later task hand-copies them.

**Files:**
- Create: `frontend/src/pages/landing/landing-shared.jsx`

**Interfaces:**
- Consumes: `Shield` from `lucide-react`; `cn` from `@/lib/utils`; `Link` from `react-router-dom`.
- Produces:
  - `export const glowBg` — string (radial gold/steel wash classes).
  - `export const secFade` — string (bottom fade `before:` classes).
  - `export function BrandMark({ className })` — Shield + "SENTINEL" wordmark + italic serif tagline. Optional `to` prop wraps it in a `<Link>`.

- [ ] **Step 1: Create the file**

```jsx
import { Shield } from "lucide-react";
import { Link } from "react-router-dom";
import { cn } from "@/lib/utils";

// Copied verbatim from auth-shell.jsx (do NOT import from that file — keep it untouched).
export const glowBg =
  "bg-[radial-gradient(ellipse_55%_50%_at_65%_35%,var(--gold-wash),transparent),radial-gradient(ellipse_40%_60%_at_15%_80%,var(--steel-wash),transparent)]";

export const secFade =
  "before:pointer-events-none before:absolute before:inset-x-0 before:bottom-0 before:h-[120px] before:bg-gradient-to-b before:from-transparent before:to-background";

export function BrandMark({ className, to }) {
  const inner = (
    <div className={cn("flex items-center gap-3", className)}>
      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[2px] border border-primary/60 bg-primary/10">
        <Shield className="h-4 w-4 text-primary" aria-hidden="true" />
      </div>
      <div>
        <p className="font-mono text-[0.6875rem] font-semibold uppercase tracking-[0.25em] text-foreground">
          Sentinel
        </p>
        <p className="font-display text-sm italic leading-tight text-muted-foreground">
          The defacement watch
        </p>
      </div>
    </div>
  );
  return to ? <Link to={to} aria-label="Sentinel home">{inner}</Link> : inner;
}
```

- [ ] **Step 2: Verify build + lint**

Run: `cd frontend && npm run build && npm run lint`
Expected: both exit 0 (file compiles; unused exports are fine — they're consumed in later tasks within the same batch).

- [ ] **Step 3: Commit**

```bash
git add frontend/src/pages/landing/landing-shared.jsx
git commit -m "feat(landing): shared BrandMark + background recipes"
```

---

### Task 2: LandingNav (auth-aware top bar)

**Files:**
- Create: `frontend/src/pages/landing/LandingNav.jsx`

**Interfaces:**
- Consumes: `BrandMark` from `./landing-shared`; `Button` from `@/components/ui/button`; `Link` from `react-router-dom`; `useAuth` from `@/contexts/AuthContext`.
- Produces: `export function LandingNav()` — fixed backdrop-blur bar.

- [ ] **Step 1: Create the file**

```jsx
import { Link } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { BrandMark } from "./landing-shared";

// Fixed top bar (nav.sc recipe). Auth-aware CTA: reading user/loading is a pure read.
// AuthProvider gates children on !loading, so loading is already false here — the
// loading branch is defensive only.
export function LandingNav() {
  const { user, loading } = useAuth();

  return (
    <header className="fixed inset-x-0 top-0 z-40 border-b border-border bg-background/94 backdrop-blur-xl backdrop-saturate-[1.2]">
      <nav className="mx-auto flex h-16 max-w-6xl items-center justify-between px-6">
        <BrandMark to="/" />
        <div className="flex items-center gap-3">
          {loading ? null : user ? (
            <Button asChild size="sm">
              <Link to="/dashboard">Go to dashboard</Link>
            </Button>
          ) : (
            <>
              <Button asChild variant="ghost" size="sm">
                <Link to="/login">Sign in</Link>
              </Button>
              <Button asChild size="sm">
                <Link to="/signup">Start free</Link>
              </Button>
            </>
          )}
        </div>
      </nav>
    </header>
  );
}
```

- [ ] **Step 2: Verify build + lint**

Run: `cd frontend && npm run build && npm run lint`
Expected: both exit 0.

- [ ] **Step 3: Commit**

```bash
git add frontend/src/pages/landing/LandingNav.jsx
git commit -m "feat(landing): auth-aware top nav"
```

---

### Task 3: HeroSection

**Files:**
- Create: `frontend/src/pages/landing/HeroSection.jsx`

**Interfaces:**
- Consumes: `Kicker`, `Button`, `Reveal`, `useAuth`, `Link`.
- Produces: `export function HeroSection()` — full-viewport editorial hero with a single `<h1>`.

- [ ] **Step 1: Create the file**

```jsx
import { Link } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { Kicker } from "@/components/ui/kicker";
import { Reveal } from "@/components/ui/reveal";

export function HeroSection() {
  const { user } = useAuth();

  return (
    <section className="relative flex min-h-[calc(100vh-4rem)] items-center px-6 py-24">
      <Reveal className="mx-auto w-full max-w-6xl space-y-8">
        <Kicker>Defacement watch</Kicker>
        <h1 className="max-w-[900px] font-display text-5xl font-medium leading-[1.1] text-foreground md:text-7xl">
          Your clients' sites,
          <br />
          under constant watch.
        </h1>
        <p className="max-w-[600px] text-[1.05rem] leading-[1.75] text-muted-foreground">
          Real-time defacement detection, uptime monitoring, and SSL tracking —
          built for agencies managing dozens of client websites.
        </p>
        <div className="flex flex-wrap items-center gap-4 pt-2">
          <Button asChild variant="magnetic" size="lg">
            <Link to={user ? "/dashboard" : "/signup"}>
              {user ? "Go to dashboard" : "Start free"}
            </Link>
          </Button>
          <Button asChild variant="outline" size="lg">
            <a href="#how-it-works">See how it works</a>
          </Button>
        </div>
      </Reveal>
    </section>
  );
}
```

- [ ] **Step 2: Verify build + lint**

Run: `cd frontend && npm run build && npm run lint`
Expected: both exit 0.

- [ ] **Step 3: Commit**

```bash
git add frontend/src/pages/landing/HeroSection.jsx
git commit -m "feat(landing): editorial hero section"
```

---

### Task 4: FeaturesSection

**Files:**
- Create: `frontend/src/pages/landing/FeaturesSection.jsx`

**Interfaces:**
- Consumes: `SectionHeading`, `DossierGrid`/`DossierCell`, `Reveal`; icons `ShieldAlert`, `Activity`, `LockKeyhole`, `Building2` from `lucide-react`.
- Produces: `export function FeaturesSection()`.

- [ ] **Step 1: Create the file**

```jsx
import { ShieldAlert, Activity, LockKeyhole, Building2 } from "lucide-react";
import { SectionHeading } from "@/components/ui/section-heading";
import { DossierGrid, DossierCell } from "@/components/ui/dossier-grid";
import { Reveal } from "@/components/ui/reveal";

const FEATURES = [
  {
    icon: ShieldAlert,
    label: "Defacement detection",
    body: "We baseline every page and flag unauthorized content changes the moment they appear.",
  },
  {
    icon: Activity,
    label: "Uptime monitoring",
    body: "Continuous availability checks catch downtime before your client does.",
  },
  {
    icon: LockKeyhole,
    label: "SSL certificate tracking",
    body: "Expiry and validity warnings so a lapsed certificate never surprises you.",
  },
  {
    icon: Building2,
    label: "Multi-client management",
    body: "Organize monitored domains per client across your whole portfolio.",
  },
];

export function FeaturesSection() {
  return (
    <section className="px-6 py-24">
      <div className="mx-auto max-w-6xl space-y-10">
        <Reveal>
          <SectionHeading
            kicker="Capabilities"
            title="Everything you need to keep sites safe"
            sub="One console for defacement, uptime, and SSL — across every domain you manage."
          />
        </Reveal>
        <DossierGrid cols="sm:grid-cols-2 lg:grid-cols-4">
          {FEATURES.map(({ icon: Icon, label, body }) => (
            <DossierCell key={label}>
              <Icon className="h-5 w-5 text-primary" aria-hidden="true" />
              <p className="mt-4 font-mono text-[0.6875rem] font-semibold uppercase tracking-[0.15em] text-foreground">
                {label}
              </p>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{body}</p>
            </DossierCell>
          ))}
        </DossierGrid>
      </div>
    </section>
  );
}
```

- [ ] **Step 2: Verify build + lint**

Run: `cd frontend && npm run build && npm run lint`
Expected: both exit 0.

- [ ] **Step 3: Commit**

```bash
git add frontend/src/pages/landing/FeaturesSection.jsx
git commit -m "feat(landing): capabilities dossier grid"
```

---

### Task 5: HowItWorksSection

**Files:**
- Create: `frontend/src/pages/landing/HowItWorksSection.jsx`

**Interfaces:**
- Consumes: `SectionHeading`, `DossierGrid`/`DossierCell`, `Reveal`.
- Produces: `export function HowItWorksSection()`. Root `<section id="how-it-works">` (hero anchor target).

- [ ] **Step 1: Create the file**

```jsx
import { SectionHeading } from "@/components/ui/section-heading";
import { DossierGrid, DossierCell } from "@/components/ui/dossier-grid";
import { Reveal } from "@/components/ui/reveal";

const STEPS = [
  {
    num: "01",
    label: "Add your domains",
    body: "Point Sentinel at the sites you manage — one at a time or in bulk.",
  },
  {
    num: "02",
    label: "We watch, automatically",
    body: "Every domain is checked on a schedule from 30 seconds to 5 minutes, depending on your plan.",
  },
  {
    num: "03",
    label: "You get instant alerts",
    body: "Defacement, downtime, or an expiring certificate — you hear about it the moment it happens.",
  },
];

export function HowItWorksSection() {
  return (
    <section id="how-it-works" className="px-6 py-24">
      <div className="mx-auto max-w-6xl space-y-10">
        <Reveal>
          <SectionHeading
            kicker="Workflow"
            title="Live in three steps"
            sub="No agents to install, no scripts to maintain. Add a domain and you're monitored."
          />
        </Reveal>
        <DossierGrid cols="sm:grid-cols-3">
          {STEPS.map(({ num, label, body }) => (
            <DossierCell key={num}>
              <p className="font-mono text-3xl font-semibold text-primary">{num}</p>
              <p className="mt-4 font-mono text-[0.6875rem] font-semibold uppercase tracking-[0.15em] text-foreground">
                {label}
              </p>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{body}</p>
            </DossierCell>
          ))}
        </DossierGrid>
      </div>
    </section>
  );
}
```

- [ ] **Step 2: Verify build + lint**

Run: `cd frontend && npm run build && npm run lint`
Expected: both exit 0.

- [ ] **Step 3: Commit**

```bash
git add frontend/src/pages/landing/HowItWorksSection.jsx
git commit -m "feat(landing): how-it-works steps"
```

---

### Task 6: PricingSection

Static teaser using the real `PLAN_FEATURES` facts (duplicated locally — do NOT import from `Billing.jsx`).

**Files:**
- Create: `frontend/src/pages/landing/PricingSection.jsx`

**Interfaces:**
- Consumes: `SectionHeading`, `DossierGrid`/`DossierCell`, `Reveal`, `Button`, `Link`; icons `Shield`, `Zap`, `Crown`, `Check` from `lucide-react`; `cn`.
- Produces: `export function PricingSection()`.

- [ ] **Step 1: Create the file**

```jsx
import { Link } from "react-router-dom";
import { Shield, Zap, Crown, Check } from "lucide-react";
import { SectionHeading } from "@/components/ui/section-heading";
import { DossierGrid, DossierCell } from "@/components/ui/dossier-grid";
import { Reveal } from "@/components/ui/reveal";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

// Facts mirror PLAN_FEATURES in Billing.jsx. Prices are static labels — the
// public page makes no api.billing.plans() call.
const PLANS = [
  {
    icon: Shield,
    label: "Starter",
    price: "Starts free",
    featured: false,
    features: [
      "Up to 10 monitored domains",
      "5-minute check intervals",
      "Uptime & defacement detection",
      "SSL certificate monitoring",
    ],
  },
  {
    icon: Zap,
    label: "Professional",
    price: "For growing agencies",
    featured: true,
    features: [
      "Up to 50 monitored domains",
      "1-minute check intervals",
      "WhatsApp alerts",
      "Weekly PDF reports",
    ],
  },
  {
    icon: Crown,
    label: "Enterprise",
    price: "For large portfolios",
    featured: false,
    features: [
      "Up to 200 monitored domains",
      "30-second check intervals",
      "Priority support",
      "Everything in Professional",
    ],
  },
];

export function PricingSection() {
  return (
    <section className="px-6 py-24">
      <div className="mx-auto max-w-6xl space-y-10">
        <Reveal>
          <SectionHeading
            kicker="Plans"
            title="Pricing that scales with your portfolio"
            sub="Start free and upgrade as you take on more clients. See full pricing after you sign up."
          />
        </Reveal>
        <DossierGrid cols="sm:grid-cols-3">
          {PLANS.map(({ icon: Icon, label, price, featured, features }) => (
            <DossierCell
              key={label}
              className={cn(
                "flex flex-col",
                featured &&
                  "border-t-2 border-t-transparent [border-image:linear-gradient(90deg,var(--primary),transparent)_1]"
              )}
            >
              <div className="flex items-center gap-2">
                <Icon className="h-5 w-5 text-primary" aria-hidden="true" />
                <p className="font-mono text-[0.6875rem] font-semibold uppercase tracking-[0.15em] text-foreground">
                  {label}
                </p>
              </div>
              <p className="mt-4 font-display text-2xl font-medium text-foreground">{price}</p>
              <ul className="mt-6 flex-1 space-y-3">
                {features.map((f) => (
                  <li key={f} className="flex items-start gap-2 text-sm text-muted-foreground">
                    <Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                    <span>{f}</span>
                  </li>
                ))}
              </ul>
              <Button asChild variant={featured ? "default" : "outline"} className="mt-8 w-full">
                <Link to="/signup">Start free</Link>
              </Button>
            </DossierCell>
          ))}
        </DossierGrid>
        <p className="text-center text-sm text-muted-foreground">
          Already have an account?{" "}
          <Link to="/billing" className="font-medium text-primary hover:text-foreground">
            See full pricing
          </Link>
        </p>
      </div>
    </section>
  );
}
```

- [ ] **Step 2: Verify build + lint**

Run: `cd frontend && npm run build && npm run lint`
Expected: both exit 0.

- [ ] **Step 3: Commit**

```bash
git add frontend/src/pages/landing/PricingSection.jsx
git commit -m "feat(landing): static pricing teaser"
```

---

### Task 7: LandingFooter + Landing shell

Assemble the shell that composes nav + sections + footer with the glow/fade background.

**Files:**
- Create: `frontend/src/pages/landing/LandingFooter.jsx`
- Create: `frontend/src/pages/landing/Landing.jsx`

**Interfaces:**
- Consumes: `BrandMark`, `glowBg`, `secFade` from `./landing-shared`; the five section components; `LandingNav`; `Link`.
- Produces:
  - `export function LandingFooter()`.
  - `export function Landing()` — the page mounted at `/`.

- [ ] **Step 1: Create the footer**

```jsx
// LandingFooter.jsx
import { Link } from "react-router-dom";
import { BrandMark } from "./landing-shared";

export function LandingFooter() {
  return (
    <footer className="border-t border-border px-6 py-12">
      <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-6 sm:flex-row sm:items-center">
        <BrandMark />
        <div className="flex items-center gap-6 font-mono text-[0.6875rem] uppercase tracking-[0.12em] text-muted-foreground">
          <Link to="/login" className="hover:text-foreground">Sign in</Link>
          <Link to="/signup" className="hover:text-foreground">Start free</Link>
        </div>
      </div>
      <p className="mx-auto mt-8 max-w-6xl text-xs text-muted-foreground">
        © Sentinel — the defacement watch.
      </p>
    </footer>
  );
}
```

- [ ] **Step 2: Create the shell**

```jsx
// Landing.jsx
import { cn } from "@/lib/utils";
import { glowBg, secFade } from "./landing-shared";
import { LandingNav } from "./LandingNav";
import { HeroSection } from "./HeroSection";
import { FeaturesSection } from "./FeaturesSection";
import { HowItWorksSection } from "./HowItWorksSection";
import { PricingSection } from "./PricingSection";
import { LandingFooter } from "./LandingFooter";

// Public marketing landing (spec 2026-07-26). Rendered OUTSIDE ProtectedRoute
// and Layout, like the auth pages. Editorial register: glow radials + bottom fade.
export function Landing() {
  return (
    <div className={cn("relative min-h-screen bg-background", glowBg, secFade)}>
      <LandingNav />
      <main className="pt-16">
        <HeroSection />
        <FeaturesSection />
        <HowItWorksSection />
        <PricingSection />
      </main>
      <LandingFooter />
    </div>
  );
}
```

- [ ] **Step 3: Verify build + lint**

Run: `cd frontend && npm run build && npm run lint`
Expected: both exit 0.

- [ ] **Step 4: Commit**

```bash
git add frontend/src/pages/landing/LandingFooter.jsx frontend/src/pages/landing/Landing.jsx
git commit -m "feat(landing): footer + page shell"
```

---

### Task 8: Wire the route (the single logic-boundary change)

**Files:**
- Modify: `frontend/src/App.jsx` (import Landing; change `/` element; remove the now-redundant protected index redirect).

**Interfaces:**
- Consumes: `Landing` from `./pages/landing/Landing`.
- Produces: `/` now serves the public landing page.

- [ ] **Step 1: Add the import**

After the auth-page imports (near line 14), add:

```jsx
import { Landing } from './pages/landing/Landing';
```

- [ ] **Step 2: Add the public route**

In the "Public Auth Routes" group, add as the first route:

```jsx
<Route path="/" element={<Landing />} />
```

- [ ] **Step 3: Remove the redundant protected index redirect**

Delete this line from inside the `<Route element={<Layout />}>` block (it previously handled `/`, now superseded by the public route):

```jsx
<Route path="/" element={<Navigate to="/dashboard" replace />} />
```

Leave the catch-all `<Route path="*" element={<Navigate to="/dashboard" replace />} />` unchanged. `Navigate` stays imported (still used by the catch-all and other redirects).

- [ ] **Step 4: Verify build + lint**

Run: `cd frontend && npm run build && npm run lint`
Expected: both exit 0.

- [ ] **Step 5: Commit**

```bash
git add frontend/src/App.jsx
git commit -m "feat(landing): serve landing page at /"
```

---

### Task 9: Verification sweep

**Files:** none (verification only).

- [ ] **Step 1: Build + lint clean**

Run: `cd frontend && npm run build && npm run lint`
Expected: both exit 0.

- [ ] **Step 2: Style-policy greps stay green**

Run each; all must return no matches:

```bash
grep -rn "rounded-\(lg\|md\|xl\|full\)" frontend/src/pages/landing
grep -rn "style={" frontend/src/pages/landing
grep -rni "teal\|cyan" frontend/src/pages/landing
```

Expected: empty output for all three.

- [ ] **Step 3: Manual dev smoke**

Run: `cd frontend && npm run dev`, then in a browser:
- Logged out → `/` shows the landing page; nav shows "Sign in" + "Start free"; hero primary says "Start free" → `/signup`; "See how it works" scrolls to the steps section; each pricing "Start free" → `/signup`.
- Logged in → `/` shows the landing page; nav and hero both show "Go to dashboard" → `/dashboard`.
- `/dashboard` still requires auth (logged out → `/login`); `/login` and `/signup` render unchanged.
- DevTools → Rendering → emulate `prefers-reduced-motion: reduce` → content fully visible, no fade animation.
- Narrow to 375px → no horizontal scroll; nav CTA and sections stack cleanly.
- Console shows no errors.

- [ ] **Step 4: Final commit (if any smoke fixes were needed)**

```bash
git add -A && git commit -m "fix(landing): verification sweep adjustments"
```

(Skip if nothing changed.)

---

## Self-Review

**Spec coverage:**
- Routing change (`/` → Landing, outside guards) → Task 8. ✓
- File structure (`pages/landing/` split) → Tasks 1–7. ✓
- LandingNav auth-aware CTA (loading/logged-in/logged-out) → Task 2. ✓
- Hero (kicker → serif → sub → magnetic + anchor CTA, Reveal) → Task 3. ✓
- Features (SectionHeading + 4-cell DossierGrid, real facts) → Task 4. ✓
- How It Works (`id="how-it-works"`, 3 numbered cells) → Task 5. ✓
- Pricing (3-tier static, featured Professional, real PLAN_FEATURES, /signup CTAs, /billing link) → Task 6. ✓
- Footer (wordmark, tagline, © , auth links) → Task 7. ✓
- No new deps / no logic-boundary edits / don't touch auth-shell → Global Constraints + Task-scoped file lists. ✓
- Motion + a11y + reduced-motion → Reveal usage in Tasks 3–6, verified in Task 9. ✓
- Style-policy greps → Task 9. ✓

**Placeholder scan:** No TBD/TODO; every code step is complete literal source.

**Type/name consistency:** `glowBg`/`secFade`/`BrandMark` defined in Task 1 and consumed by exact name in Tasks 2, 7. `LandingNav`/`HeroSection`/`FeaturesSection`/`HowItWorksSection`/`PricingSection`/`LandingFooter` produced in Tasks 2–7 and imported by exact name in Task 7. `Landing` produced in Task 7, imported in Task 8. `#how-it-works` anchor set in Task 5, referenced by hero in Task 3. Primitive props (`Kicker rule`, `SectionHeading kicker/title/sub`, `DossierGrid cols`, `DossierCell to/className`, `Button variant/size/asChild`, `Reveal delay`) all match the verified Reference block.
