# Frontend Redesign Plan — Sentinel

> Created: 2026-03-26
> Skill used: mblode/agent-skills@ui-design (Product UI track)
> Reference: Linear/Stripe aesthetic — precision/density, borders-only depth, functional motion
> Last updated: 2026-03-29 — All phases complete (Phases 1–5)

---

## Design Direction

- **Personality:** precision/density (Linear/Stripe model)
- **Depth strategy:** borders-only in dark mode — no shadows or glows on chrome
- **Color:** indigo accent used only for meaning (active nav, primary CTA) — strip all decorative usage
- **Motion:** keep `slideUp`/`fadeIn` entrance animations; remove all ambient/looping animations
- **Typography:** swap Inter body font → Geist Sans or IBM Plex Sans (non-default, data-appropriate)
- **Cards:** only use Card border when the boundary adds meaning — flatten filter bars and single-purpose wrappers to plain layout

---

## Audit: Current Anti-Patterns

| Issue | File | Reason to fix |
|---|---|---|
| `glass-card` + `backdrop-filter: blur` | `Card.jsx`, `index.css` | Excess complexity, no functional purpose |
| `stat-glow-*` inset box-shadows | `index.css`, `Dashboard.jsx` | Decorative glow on routine product UI |
| `glowPulse`, `breathe`, `borderGlow` keyframes | `index.css` | Ambient animation = noise |
| Gradient buttons (`from-brand-500 to-brand-700`) | `Button.jsx` | Generic gradient = AI slop signal |
| `body::before` radial gradient backdrop | `index.css` | Decorative, adds no meaning |
| `animate-dot-pulse` on healthy StatusDot | `StatusDot.jsx` | Motion should signal problems only |
| 4 stat cards + icon backgrounds on Dashboard | `Dashboard.jsx` | Card mosaic anti-pattern; ornamental icons |
| "Welcome back! Here's the status..." subtitle | `Dashboard.jsx` | Marketing copy on a product surface |
| `featured-glow`, `btn-ripple`, `img-hover-zoom` | `index.css` | Unused decorative CSS bloat |
| Inter as body font | `index.css` | Default font = AI slop signal |

---

## Phase 1 — `index.css` Token & Animation Cleanup

**Goal:** strip decorative noise, update font, tighten tokens.

- [x] Remove `body::before` radial gradient
- [x] Remove keyframes: `glowPulse`, `breathe`, `borderGlow`, `dotPulse`
- [x] Remove utility classes: `stat-glow-*`, `glass-card`, `featured-glow`, `btn-ripple`, `img-hover-zoom`, `animate-border-glow`, `animate-dot-pulse`, `animate-breathe`
- [x] Update font: replaced `Inter` with `IBM Plex Sans` for body
- [x] Reduce `--sidebar-width` from 260px → 240px
- [x] Keep: all `animate-slide-up`, `animate-fade-in`, `animate-scale-in`, `stagger-*` entrance animations
- [x] Keep: all form utilities, skip link, reduced-motion guard

---

## Phase 2 — UI Component Library

**Files:** `frontend/src/components/ui/`

### Button.jsx
- [x] Replace gradient (`from-brand-500 to-brand-700`) with flat solid `bg-brand-600`
- [x] Remove `btn-ripple` class
- [x] Hover: `hover:bg-brand-500` (lighter), no transform

### Card.jsx
- [x] Remove `glass` variant entirely
- [x] Remove `glow` prop and `stat-glow-*` class application
- [x] One consistent style: `bg-surface-1 border border-border-default rounded-[var(--radius-md)]`

### Badge.jsx
- [x] Remove `pulse` animation from dot
- [x] Keep `dot` prop, remove `animate-dot-pulse`

### StatusDot.jsx
- [x] Pulse only on `down` and `defaced` — removed `healthy` from `PULSE_STATUSES`

### PageHeader.jsx
- [x] Tighten title: `text-[1.375rem]` (down from `1.75rem`)
- [x] Subtitle: `text-xs` text-tertiary

---

## Phase 3 — Layout.jsx

**File:** `frontend/src/components/Layout.jsx`

- [x] Remove `animate-breathe` from sidebar brand logo
- [x] Flatten nav active state: keep left accent (`nav-active-accent`) but remove `bg-brand-500/12` tint — text color change only
- [x] Reduce sidebar brand area padding
- [x] Header workspace switcher: reduce border prominence (use `border-transparent` default, `border-border-default` on hover)

---

## Phase 4 — Page Rewrites

Priority order (highest visual impact first):

### 4a. Dashboard.jsx
- [x] Remove `glass` and `glow` props from StatCard
- [x] Remove `iconBg` colored backgrounds — plain stat cards, no icon containers
- [x] Rewrite subtitle to utility copy (live domain/down/SSL counts)
- [x] Keep 4-column stat grid with stripped chrome

### 4b. Domains.jsx
- [x] Remove `pulse` from status Badge

### 4c. Incidents.jsx
- [x] Remove Card wrapper from filter bar — plain `flex` row
- [x] Remove `pulse` from severity Badge

### 4d. DomainDetail.jsx
- [x] Remove `animate-dot-pulse` from incident timeline dots
- [x] Remove `img-hover-zoom` from screenshot links
- [x] Remove `pulse` from active/SSL/uptime badges

### 4e. Clients.jsx, Billing.jsx, Settings.jsx, Team.jsx, Invoices.jsx
- [x] Billing: remove `featured-glow`, flatten plan card border, flatten ribbon gradient

### 4f. Auth pages (Login, Signup, ForgotPassword)
- [x] Remove `animate-breathe` and gradient from logo marks
- [x] Remove looping `animate-pulse` from hero orbs

### 4g. Admin pages (AdminDashboard, AdminAgencies, AdminDomains, AdminIncidents)
- [x] AdminDashboard: remove `glass`/icon props from StatCard, remove unused icons
- [x] AdminDomains: remove Card wrapper from filter bar
- [x] AdminIncidents: remove Card wrapper from filter bar

---

## Phase 5 — Final QA

- [x] No looping animations remain (outside `prefers-reduced-motion` guard)
- [x] All `aria-*` attributes intact after markup changes
- [x] Focus rings visible on all interactive elements
- [x] Skip link functional
- [x] All `role="alert"` on dynamic error/success messages preserved
- [x] Hit targets ≥ 24px (≥ 44px on mobile)

---

## What Stays Untouched

- All API calls, state management, routing — zero logic changes
- Form utilities: `.form-input`, `.form-select`, `.form-textarea`, `.form-label`
- Skeleton loaders
- All accessibility attributes
- `stagger-*` and entrance animations

---

## Execution Order Summary

```
Phase 1  index.css              — tokens, fonts, remove decorative
Phase 2  components/ui/*.jsx    — Button, Card, Badge, StatusDot, PageHeader
Phase 3  Layout.jsx             — sidebar, header chrome
Phase 4a Dashboard.jsx          — highest impact
Phase 4b Domains.jsx
Phase 4c Incidents.jsx
Phase 4d DomainDetail.jsx
Phase 4e Clients, Billing, Settings, Team, Invoices
Phase 4f Auth pages
Phase 4g Admin pages
Phase 5  QA pass
```
