# Spec #3 — Frontend i18n + RTL

**Date:** 2026-08-09
**Status:** Design — pending review
**Depends on:** `2026-07-28-i18n-foundation-design.md` (spec #1, shipped)
**Blocks:** nothing. Spec #2 (backend strings) and #4 (Arabic notifications) are independent.

---

## Problem

Spec #1 built the locale plumbing and proved it end to end with a single string — the
Groups nav label. Everything else in the UI is hardcoded English. Switching to Arabic
today produces a half-flipped interface: the layout mirrors, one nav item translates,
and the remaining ~133 strings stay English with their punctuation displaced by the
bidi algorithm.

The translation itself is mechanical. The real work is that the dossier design language
is built on typographic devices that do not exist in Arabic script:

| Device | Usages | Arabic behaviour |
|---|---|---|
| `tracking-[0.12em … 0.25em]` | 69 across 32 files | **Severs letter joining.** Arabic words render as disconnected glyphs. Native readers see broken text, not styling. |
| `uppercase` | 80 across 32 files | No-op. Arabic has no letter case. |
| `font-display` (Cormorant Garamond) | page titles | No Arabic glyphs. Falls back to an unstyled system face. |
| `font-sans` / `font-mono` (Inter / JetBrains Mono) | everything | No Arabic glyphs. Arabic currently renders in whatever the browser picks. |

`frontend/src/i18n/catalogs/ar.js:8-13` already records this as spec #3's problem.

## Goals

1. Every user-visible string in the app UI resolves through `t()`.
2. Arabic renders in a typographic register that is correct for the script, without
   diluting the dossier identity in English.
3. Arabic text ships in a font chosen for it, self-hosted, matching the existing loading strategy.
4. RTL layout is correct for mixed-direction content (English URLs and emails inside Arabic UI).

## Non-goals

- **Landing page.** Stays English — Arabic is a convenience locale, not co-primary.
- **Backend error strings.** 117 strings, spec #2.
- **Arabic PDF reports.** `pdfkit` cannot shape Arabic; spec #4. The PDF path stays pinned to English.
- **Regional variants.** Two locales: `en`, `ar`.
- **Native-quality Arabic copy.** See "Copy provenance" — drafted, not professionally translated.

## Decisions

| Decision | Choice | Rationale |
|---|---|---|
| i18n library | **Keep the hand-rolled `t()`** | The existing implementation (`LocaleContext.jsx:97-114`) already has the fallback chain and `{param}` interpolation. The case for a library is plural rules and lazy namespaces; there are **5 counted strings** and one true plural in the entire UI, and 133 strings is ~6KB. `react-i18next` would add ~40KB and a migration for no capability this app uses. |
| Arabic typography | **Script-specific register** | Arabic drops tracking/uppercase and repays the lost hierarchy with weight, size, and the existing gold accent colour. English keeps the full dossier treatment. |
| Register mechanism | **CSS variables overridden under `[dir="rtl"]`** | Primitives reference a variable instead of a hardcoded value, so one block flips all 69 tracking usages. The alternative — each primitive reading `dir` from context — touches ~12 files and obliges every future component to remember the rule. |
| Arabic font | **IBM Plex Sans Arabic** (`@fontsource/ibm-plex-sans-arabic@5.3.0`) | Designed as the Arabic companion to Latin IBM Plex, so it sits naturally beside Inter. Weights 400/500/600 match the existing scale. Self-hosted via `@fontsource`, consistent with the other three faces. |
| Catalog shape | **One file per locale, dot-keyed namespaces** | 133 strings is ~200 lines. Per-namespace files add import ceremony at a size that does not need it. Namespacing is by key prefix (`domains.*`), so splitting later is a mechanical move. |
| Plurals | **`plural(count, {one, other})` helper** | Covers the five call sites. Arabic uses `other`, correct for the counts these strings display. Arabic's full six-form system is real, but implementing it for five strings is over-engineering. |

### Copy provenance

Arabic strings are drafted by Claude, not a native speaker or professional translator.
Standard UI vocabulary (Save, Cancel, Settings, Domains) is low-risk. Security-domain
terminology is not — "defacement", "baseline", "incident severity", and "workspace" have
no single settled Arabic rendering, and a wrong choice reads as unprofessional to the
exact users Arabic support exists to serve.

Strings whose terminology is uncertain are marked `// REVIEW:` in `ar.js` so a native
review pass is targeted rather than a full re-read. **A native review is a prerequisite
for showing Arabic to customers**, not an optional polish step.

## Design

### 1. Typographic register

Tracking values become theme variables. Today four distinct values are hardcoded across
69 usages: `0.25em` (kickers, 6×), `0.2em` (table headers, 20×), `0.15em` (badges, 28×),
`0.12em` (buttons, tabs, 15×).

```css
/* index.css — :root */
--tracking-kicker: 0.25em;   /* kicker, section labels */
--tracking-header: 0.2em;    /* table headers */
--tracking-badge:  0.15em;   /* badges, status chips */
--tracking-button: 0.12em;   /* buttons, tabs, nav */

/* Arabic: letterspacing severs letter joining — a tracked Arabic word
   renders as disconnected glyphs, which reads as broken text rather
   than as styling. Uppercase has no meaning in Arabic script. */
[dir="rtl"] {
  --tracking-kicker: 0;
  --tracking-header: 0;
  --tracking-badge:  0;
  --tracking-button: 0;
}
[dir="rtl"] .uppercase { text-transform: none; }
```

Primitives reference the variable using **Tailwind v4 parenthesis syntax**:

```jsx
// before: tracking-[0.25em]
// after:  tracking-(--tracking-kicker)
```

> **Verified.** `tracking-(--tracking-kicker)` compiles under Tailwind v4 (probe built
> against this repo, variable present in emitted CSS). The v3 form
> `tracking-[var(--x)]` is **not** the v4 syntax and must not be used.

`uppercase` is a utility, not a value, so it cannot take a variable — it is overridden
with a plain rule. Both blocks live after `@theme inline` in `index.css`; there is no
`@layer` in this stylesheet, so ordering alone governs precedence.

**Hierarchy compensation.** Arabic loses the visual density that tracking and caps
provide. It is repaid with devices the design already owns: kickers keep `text-primary`
gold and `font-semibold`, and gain one step of size under `[dir="rtl"]`. No new colour
or weight is introduced.

**Display face.** Cormorant Garamond has no Arabic coverage. Arabic page titles fall
back to IBM Plex Sans Arabic at a lighter weight and larger size — the editorial quality
comes from scale and airiness rather than from a serif, because no Arabic serif in the
`@fontsource` catalogue pairs convincingly with Cormorant. English titles are unchanged.

### 2. Font loading

```js
// main.jsx — alongside the existing three faces
import '@fontsource/ibm-plex-sans-arabic/400.css';
import '@fontsource/ibm-plex-sans-arabic/500.css';
import '@fontsource/ibm-plex-sans-arabic/600.css';
```

Appended to the existing stacks so Latin still resolves to Inter/JetBrains Mono first
and only Arabic codepoints fall through:

```css
--font-sans: 'Inter', 'IBM Plex Sans Arabic', system-ui, sans-serif;
--font-mono: 'JetBrains Mono', 'IBM Plex Sans Arabic', ui-monospace, monospace;
--font-display: 'Cormorant Garamond', 'IBM Plex Sans Arabic', 'Georgia', serif;
```

Adds ~3 woff2 files. Bundle delta is reported at verification; if material, Arabic
weights can be lazy-loaded on locale switch.

### 3. Catalog structure

```
frontend/src/i18n/catalogs/en.js   ~200 lines
frontend/src/i18n/catalogs/ar.js   ~200 lines
```

Namespaces by key prefix: `nav.* common.* auth.* settings.* domains.* incidents.*
clients.* team.* billing.* invoices.* admin.* empty.* errors.*`

`common.*` holds strings repeated across pages (Save, Cancel, Delete, Edit, Loading,
Search) — these are the majority of the count and the cheapest to get right.

The `ar → en → key` fallback (`LocaleContext.jsx:101-109`) is unchanged, so a missing
Arabic key degrades to English rather than breaking, and Arabic coverage can land
incrementally.

**Plural helper**, added to `LocaleContext` and exposed through `useLocale()`:

```js
const plural = (count, { one, other }) =>
  locale === 'en' && count === 1 ? one : other;
```

Five call sites: `Domains.jsx:177`, `Incidents.jsx:152`, `AdminIncidents.jsx:165`,
`AdminDomains.jsx:160`, and the Team member count.

### 4. RTL correctness

**Mixed-direction content.** The bug visible today — `.Manage your workspace profile`
with the period displaced — is the Unicode bidi algorithm reordering neutral characters
at the boundary of an LTR run inside an RTL container. Translating the strings resolves
most of it. What remains is **user data that is inherently LTR**: domain URLs, email
addresses, IP addresses, timestamps. These get `dir="ltr"` on the element, paired with
`text-start` so alignment still follows the reading direction.

Applies to: the domain URL column, admin email fields, invoice IDs, and the activity
feed's domain links.

**Logical properties.** Commit `4458eb8` already converted `ml-/mr-/pl-/pr-/border-l/
text-left` to logical equivalents. This spec verifies no physical-direction utilities
regressed, via grep gate.

**Directional icons.** Chevrons, arrows, and the sidebar collapse indicator point the
wrong way under RTL. They flip with `[dir="rtl"] .icon-directional { transform: scaleX(-1) }`,
applied by adding the class at the ~8 affected call sites. Non-directional icons
(globe, shield, gear) are untouched.

**Numerals.** Western Arabic digits (`0-9`) throughout, matching how Gulf software
conventionally renders numbers. No `Intl.NumberFormat` locale switch for digit shaping.

### 5. Files touched

| Area | Files | Change |
|---|---|---|
| Catalogs | 2 | ~133 keys each |
| `LocaleContext.jsx` | 1 | `plural()` helper, exposed via context |
| `index.css` | 1 | tracking variables, `[dir="rtl"]` block, font stacks |
| `main.jsx` | 1 | Arabic font imports |
| `ui/` primitives | ~12 | `tracking-[Xem]` → `tracking-(--tracking-X)` |
| Pages & components | 21 | hardcoded strings → `t()` calls (14 pages + 4 admin pages + 3 non-`ui` components) |

## Verification

1. `npm run build` and `npm run lint` — exit 0.
2. `grep -rn "tracking-\[" frontend/src/components/ui/` — zero matches (all variable-driven).
3. Unit tests: `t()` fallback chain (`ar` hit → `en` fallback → key echo); `plural()` in both locales.
4. **Arabic letter joining** — the load-bearing check. Render Settings, Dashboard, Domains,
   and Login in Arabic and confirm words render as connected forms, not isolated glyphs.
   This is the failure mode the whole register exists to prevent, and it is only visible
   to the eye — no automated check catches it.
5. Mixed-direction: a domain URL and an email address inside Arabic UI render LTR with
   punctuation correctly placed.
6. Both locales at 1x DPR — Arabic at 11px floor must stay legible; if IBM Plex Sans
   Arabic is fragile at that size, the floor rises for Arabic only.
7. Bundle delta reported.
8. Locale switch round-trip: switch to Arabic, reload, confirm persistence; log out and
   back in as an English user, confirm no Arabic leaks (the `LocaleContext.jsx:39-48`
   logout path).

## Risks

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Drafted Arabic reads as machine-translated | High | Medium | `// REVIEW:` markers on domain terms; native review gated before customer exposure. Recorded honestly rather than presented as finished. |
| `[dir="rtl"]` block missed by a future component | Medium | Low | Variables are the default path — a new component copying an existing primitive inherits them. Grep gate catches hardcoded values. |
| Arabic at 11px micro-type is illegible | Medium | Medium | Verified at 1x DPR; Arabic-only floor raise is a one-variable change. |
| Bundle growth from a fourth font family | Low | Low | Measured at verification; lazy-load on locale switch if material. |
| Translating 21 files regresses layout | Medium | Medium | Arabic strings differ in length from English; visual check covers the four highest-traffic pages, and `truncate` already guards the table cells. |

## Follow-ups

- Native Arabic review pass (**prerequisite for customer-facing Arabic**).
- Spec #2: backend's 117 error strings — until then, API errors surface in English inside Arabic UI.
- Spec #4: Arabic notification rendering; PDF stays English until shaping is solved.
- Landing page localisation, if Arabic ever moves from convenience to co-primary.
