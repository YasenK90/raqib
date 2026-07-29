# i18n Foundation — Locale Plumbing (Spec 1 of 4)

**Created:** 2026-07-28
**Branch:** `feat/ui-redesign` (or a fresh branch off it once that work merges)
**Status:** Draft, pending user review

---

## Context

Sentinel has no internationalization of any kind: no i18n library, no `dir` attribute, no locale
column, 117 hardcoded English error strings in the API and ~133 in the UI. The owner wants an Arabic
translation and is planning further features.

Timing is the reason this spec exists now. The two halves of "Arabic support" have opposite cost
curves:

- **Structural work** (locale plumbing, logical CSS, direction switching, typographic register) costs
  in proportion to how much UI exists. Every feature added before it makes the conversion bigger, and
  every component written with `ml-4` instead of `ms-4` is debt paid twice.
- **Translation content** costs in proportion to string count and is independent of when it happens.
  It parallelizes and blocks nothing.

So: pay the structural cost while the app is 18 pages, and let the content wait.

English stays the default and primary language; Arabic is a convenience for users who prefer it (owner
decision, 2026-07-29). That lowers the bar for translation *coverage* but not for the plumbing — the
structural argument above holds regardless of how much Arabic content ever ships. The market context
that prompted the request: seed fixtures are Gulf companies with `+971` / `+966` numbers, and
`src/alerts/*` formats every date as `en-AE` in `Asia/Dubai`.

## Decomposition

"Arabic translation" is four independent subsystems. This spec is **#1 only**.

| # | Subsystem | Scope | Blocked by |
|---|---|---|---|
| **1** | **Locale plumbing** | Schema, resolution, selectors, `dir`/`lang`, `t()` mechanism on both sides, one string proven end to end | — |
| 2 | Backend string extraction | 117 error strings → keyed catalog; normalize error response shape | 1 |
| 3 | Frontend i18n + RTL | i18n library choice, ~133 UI strings, full RTL pass, Arabic font stack, Arabic typographic register. App UI only — the landing page stays English (see "Positioning") | 1 |
| 4 | Arabic notification rendering | **`pdfkit` cannot shape Arabic** — see below. Emails and WhatsApp are fine. **Optional** given Arabic's convenience tier | 1 |

### Why #4 is separate and non-trivial

`pdfkit` (`^0.15.0`) has no bidirectional algorithm and no complex-script shaping. Arabic text passed
to it renders as isolated, unjoined glyphs in logical (LTR) order. No font substitution fixes this —
the shaping engine is absent. Output would be confidently wrong documents sent to customers.

Options for #4, deferred: pre-shape text before handing it to pdfkit, or replace the PDF path with
HTML → Puppeteer (`puppeteer ^23.0.0` is already a dependency for screenshots, so the dependency cost
is zero). Not decided here — and given Arabic's convenience tier, "PDF reports stay English" is a
legitimate outcome rather than a failure. What is *not* acceptable is passing Arabic to pdfkit and
shipping broken glyphs, so whichever way #4 goes, the PDF path must explicitly pin itself to English
until shaping works.

Emails (`incidentEmail.js`) and WhatsApp (`whatsapp.js`) are HTML/Unicode and render Arabic natively —
they need only translated strings, which is #2-adjacent work.

## Goals

1. A user's UI language and a workspace's notification language are stored, resolvable, and settable.
2. Both frontend and backend have a `t(key, ...)` mechanism whose call signature will survive the
   library choice in spec #3.
3. `dir` and `lang` flip correctly on the document.
4. One real string switches language end to end — Postgres → API → rendered pixel.

## Non-goals

- **Not translating the app.** The 117 backend and ~133 frontend strings stay English (specs #2, #3).
- **Not choosing an i18n library.** Deferred to #3 deliberately — see "Frontend" below.
- **Not the Arabic font stack or typographic register.** Spec #3.
- **Not Arabic PDF rendering.** Spec #4.
- **No regional variants** (`en-AE`, `ar-SA`). Two locales: `en`, `ar`.
- Arabic UI will not look *finished* after this spec. See "Known incompleteness".

## Decisions

| Decision | Choice | Rationale |
|---|---|---|
| User locale home | New `profiles` table | See correction below |
| Workspace locale home | `workspaces.locale` column | Notification language belongs to the tenant |
| Locale set | `en`, `ar` — no regional variants | MSA is correct for Gulf business use and dialect-neutral; variants double keys for near-identical content |
| Default | `'en'` for both | See "Positioning" below |
| Arabic tier | Convenience locale, not co-primary | Owner decision, 2026-07-29 |
| First slice | Thin vertical, end to end | Proves the chain carries a value rather than trusting untested plumbing |
| i18n library | **None yet** | Deferred to #3 with the real workload in hand |

### Positioning: English is the product, Arabic is a convenience

Confirmed by the owner 2026-07-29: English is the default and primary language. Arabic exists so
Arabic-speaking users *can* work in Arabic, not because the product is bilingual.

This is a scope constraint on the later specs, not just a default value:

- **Spec #3 does not need full Arabic parity.** The app UI (the part operators use daily) is where
  Arabic pays off. The marketing landing page can stay English-only — visitors there are pre-signup and
  the page is the least valuable surface to translate.
- **Spec #4 may not need to happen.** Replacing `pdfkit` or building a shaping pipeline is real work to
  make PDFs render Arabic. For a convenience locale, English-only PDF reports are a defensible
  shipping position. Cheaper interim option: keep the PDF English regardless of `workspaces.locale`,
  and state that in the UI next to the notification-language selector so it isn't a silent gap.
- **Arabic keys may lag English.** The `ar → en → key` fallback chain already handles a partial Arabic
  catalog gracefully, so Arabic translation can land incrementally instead of as a gate.

What this does *not* relax: the structural work in this spec, and the logical-CSS conversion. Those are
cheap now and expensive later regardless of how much Arabic content ever ships — that timing argument is
the whole reason this spec comes before more features.

### Correction: `profiles`, not `memberships.locale`

An earlier verbal recommendation was `memberships.locale`, on the grounds that `requireWorkspace`
already reads that row so locale would cost no extra query. That optimized the wrong thing:

- It makes locale **per user-per-workspace**, so switching workspaces would silently change UI
  language — surprising, and a feature nobody asked for.
- An invited-but-not-yet-joined user has no membership row, so no place to store a preference.

`profiles` is the correct home, and is where future per-person settings (timezone, notification
preferences, display density) belong. It costs one added query per authenticated request, stated
plainly rather than hidden.

### Correction: no cross-fallback between the two locales

An earlier verbal suggestion was a chain — `memberships.locale ?? workspaces.locale ?? 'en'` — so a
new member inherits the workspace language. That is also wrong: it couples two values that answer
different questions. Under that chain, changing a workspace's *notification* language would move
every member's *UI* language.

The two resolutions are independent. The only shared fallback is the literal `'en'`:

```
UI + API errors  →  profiles.locale    ?? 'en'     (follows the actor)
Notifications    →  workspaces.locale  ?? 'en'     (follows the addressee)
```

### Why notifications are workspace-scoped, not per-user

Verified in the code — all three channels send to a single shared address per workspace and none
iterate over members:

- `src/alerts/incidentEmail.js:160` → `workspace.email`
- `src/alerts/pdfReport.js:187` → `workspace.email`
- `src/alerts/whatsapp.js:62` → `workspace.whatsapp_number`

One address cannot receive two languages, so a per-user notification locale would have nothing to act
on. If a workspace ever has members who genuinely don't share a language, the fix is **per-member
notification delivery** — a features change, not a locale change. Recorded as a follow-up so the
notification layer can be designed for multiple recipients when that day comes.

---

## Data model

All changes to `supabase/migrations/00000000000001_base_schema.sql`, edited in place (consistent with
the groups pivot — the file is untracked, unshipped, and there is no production data).

### `profiles`

```sql
-- ============================================================================
-- N. PROFILES — Per-person app preferences (keyed to auth.users.id)
-- ============================================================================
CREATE TABLE profiles (
    user_id    UUID PRIMARY KEY,          -- references auth.users.id (no FK; matches workspaces.auth_user_id convention)
    locale     TEXT NOT NULL DEFAULT 'en' CHECK (locale IN ('en', 'ar')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TRIGGER trg_profiles_updated_at
    BEFORE UPDATE ON profiles FOR EACH ROW EXECUTE FUNCTION update_updated_at();
```

No FK to `auth.users` — this matches the existing convention (`workspaces.auth_user_id` and
`memberships.user_id` are both bare UUIDs with a comment, not FKs).

RLS: a user reads and updates only their own row.

```sql
ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
CREATE POLICY profiles_select_own ON profiles FOR SELECT
    USING (user_id = (select auth.uid()));
CREATE POLICY profiles_update_own ON profiles FOR UPDATE
    USING (user_id = (select auth.uid()))
    WITH CHECK (user_id = (select auth.uid()));
```

No INSERT policy: rows are created by the `handle_new_user()` trigger, which is `SECURITY DEFINER` and
bypasses RLS.

### `workspaces.locale`

```sql
locale  TEXT NOT NULL DEFAULT 'en' CHECK (locale IN ('en', 'ar')),
```

Added to the `workspaces` table definition. No new policy — the existing `workspaces_update_admin`
already governs it, which is correct: notification language is an admin-level setting.

### Row creation

Extend the existing `handle_new_user()` trigger — it already inserts a workspace and an owner
membership, so this is one more statement in the same function, not a new trigger:

```sql
INSERT INTO public.profiles (user_id) VALUES (NEW.id);
```

Backfill for users created before this migration (idempotent, safe to re-run):

```sql
INSERT INTO public.profiles (user_id)
SELECT id FROM auth.users
ON CONFLICT (user_id) DO NOTHING;
```

### Seed

`scripts/seed.js` sets one workspace to `locale: 'ar'` and one seeded user's profile to `'ar'`, so both
resolution paths are observable in dev without hand-editing rows. The trigger creates profiles
automatically, so the seed **updates** rather than inserts them.

---

## Backend

### `src/i18n/`

```
src/i18n/index.js            — t(key, locale, params)
src/i18n/catalogs/en.js      — flat dot-keyed object
src/i18n/catalogs/ar.js      — same keys, Arabic values
```

`t(key, locale = 'en', params = {})`:

- Resolves `catalogs[locale][key]`; on miss falls back to `catalogs.en[key]`; on miss returns `key`
  itself and logs a warning.
- **Never throws.** A missing translation must not turn a working endpoint into a 500.
- **Never returns empty.** A rendered key is ugly enough to get noticed and fixed; an empty string is
  an invisible bug.
- Interpolates `{name}`-style placeholders from `params`.

Catalog keys are flat and dot-namespaced (`'errors.groups.fetchFailed'`) — not nested objects. Flat
keys make the missing-key check a single lookup and keep the file greppable against call sites.

### Locale on the request

- `requireAuth` (`src/middleware/auth.js:28`) gains one `profiles` select after the JWT check and sets
  `req.locale`. On any error or missing row, `'en'`. This is a real added query per authenticated
  request — accepted, and noted here so it isn't discovered later as a mystery.
- `req.workspace.locale` needs no work: `requireWorkspace` (`:116`) already does `select('*')`.
- A small `contentLanguage` middleware sets `Content-Language: <req.locale>` on responses, so the
  frontend can confirm what the server used rather than assume.

### Error response shape (recorded, not fixed here)

The existing 117 error responses use two incompatible shapes:

```js
{ error: 'Failed to fetch groups.' }                                    // human sentence in `error`
{ error: 'Forbidden', message: 'You are not a member of this workspace.' } // code + sentence
```

Only the second has a clean slot for a translated string. **Target shape, for spec #2 to normalize as
it extracts:**

```js
{ error: '<stable machine code>', message: t('<key>', req.locale) }
```

This also unblocks something the frontend cannot do today: branch on stable `error` codes instead of
matching English prose. Not fixed in this spec — 117 call sites is spec #2's job.

### The one proof string

`src/routes/groups.js` — `'Failed to fetch groups.'` → `t('errors.groups.fetchFailed', req.locale)`,
in the target shape. Chosen because `GET /api/groups` already has coverage in
`tests/security/idor.test.js`, so there is existing structure to extend.

---

## Frontend

### No i18n library in this spec

Deliberate. The slice needs one thing: a key→string function for the active locale. Choosing between
`react-i18next`, `lingui`, and `react-intl` is a real decision — extraction tooling, ICU message
syntax, plural rules, bundle size — and it should be made in spec #3 against the actual 133-string
workload. Choosing now, with one string to show, is choosing blind.

### `LocaleContext`

`frontend/src/contexts/LocaleContext.jsx` — roughly 40 lines, exposing `useLocale()` →
`{ locale, dir, setLocale, t }`.

- `locale` initialized from `api.auth.me()` (which returns the profile) with a `localStorage` cache to
  avoid a flash of English on reload. Falls back to `'en'`.
- `dir` derived: `locale === 'ar' ? 'rtl' : 'ltr'`.
- `setLocale(next)` calls `api.auth.updateProfile({ locale: next })`, updates state, writes the cache.
- `t(key, params)` reads `frontend/src/i18n/{en,ar}.js` — **same call signature as the backend's `t`**,
  minus the locale argument (it comes from context). When #3 picks a library, `t` is swapped for the
  library's and every call site keeps working.

Mounted inside `AuthProvider` in `App.jsx` (it depends on the profile) and above the router.

### Direction on the document

An effect in `LocaleContext` sets `document.documentElement.dir` and `.lang`. On `<html>`, not a
wrapper `<div>` — scrollbar placement, native form control rendering, and text-selection behavior all
key off the root element. `frontend/index.html` currently has `lang="en"` and no `dir`; it gains
`dir="ltr"` as the pre-hydration default.

### Logical CSS conversion

70 physical-direction utilities → logical equivalents (Tailwind v4 supports all natively):

| Physical | Logical |
|---|---|
| `ml-*` / `mr-*` | `ms-*` / `me-*` |
| `pl-*` / `pr-*` | `ps-*` / `pe-*` |
| `border-l*` / `border-r*` | `border-s*` / `border-e*` |
| `rounded-l*` / `rounded-r*` | `rounded-s*` / `rounded-e*` |
| `text-left` / `text-right` | `text-start` / `text-end` |
| `space-x-*` | `gap-*` where the parent is already flex/grid |

They cluster usefully — `ui/dropdown-menu.jsx` (7), `ui/alert.jsx` (6), `ui/sonner.jsx` (5), then a
long tail of 1–2 per page. Roughly 18 of 70 live in three primitives, so those three fix most
component-level breakage at once.

**Two need judgment, not substitution:**

- `ui/alert.jsx` uses `border-l-2` as the dossier left-rule motif, and `ui/dossier-grid.jsx` uses
  `before:left-0` + `before:border-l-2` for the row hover sweep. Both mean *leading edge*, which in
  RTL is the right. `border-s-2` gets this right automatically; the arbitrary `before:left-0` needs
  `before:start-0` and **will not be found by grepping for `-l-`**.

### Date and number formatting

15 `toLocaleDateString` / `toLocaleString` call sites, most pinned to `'en-US'`. These move to a shared
`frontend/src/lib/format.js` — `formatDate(date, locale, opts)` and `formatDateTime(date, locale)`.

**Numeral system decision:** `ar` locale formatting renders Arabic-Indic numerals (٢٠٢٦) by default,
which breaks digit alignment in a monospace ops table. The helper uses `ar-u-nu-latn` (Latin digits)
for **data contexts** — tables, stat values, timestamps — and the plain locale default for prose. This
is a deliberate design call, recorded so it isn't silently reversed.

### The one proof string

The sidebar "Groups" nav label in `frontend/src/components/Layout.jsx` → `t('nav.groups')`. Visible on
every page, so if it flips to "المجموعات" the whole chain is confirmed.

### Settings: two separate selectors

Deliberately not one control:

1. **"Language"** — personal, writes `profiles.locale`, changes what you see. Takes effect immediately.
2. **"Notification language"** — workspace-level, writes `workspaces.locale`, labeled explicitly as
   governing emails, PDF reports, and WhatsApp alerts rather than the interface. Visible to
   owner/admin only, matching the existing `workspaces_update_admin` policy.

### API additions

- `api.auth.updateProfile(data)` → `PATCH /auth/profile` (new route, updates `profiles.locale`)
- `GET /auth/me` response gains `profile: { locale }`
- `api.auth.updateWorkspace` already exists and covers `workspaces.locale`

---

## Testing

Backend (Jest — run with `--coverage=false --forceExit`):

| Area | Cases |
|---|---|
| `t()` unit | key resolves per locale; `ar` miss falls back to `en`; total miss returns the key; `{param}` interpolation |
| Locale resolution | `profiles.locale = 'ar'` → `req.locale === 'ar'`; missing row → `'en'`; DB error → `'en'` |
| Integration | `GET /api/groups` failure path returns the Arabic `message` when the caller's profile is `ar`, and `Content-Language: ar` |
| Isolation | `PATCH /auth/profile` cannot modify another user's row (extends `tests/security/idor.test.js`) |

Frontend has no test runner. Verification is `npm run build` plus manual checks in "Verification".

---

## Verification

1. `npm run lint` — exit 0
2. `npx jest --coverage=false --forceExit` — no new failures beyond the documented baseline
   (17 failures / 73 passing as of 2026-07-28; see the beyond-agencies plan's execution log)
3. `cd frontend && npm run build` — exit 0
4. `./node_modules/.bin/supabase db reset && npm run seed` — clean apply; one workspace and one profile
   seeded as `ar`
5. Manual, as a seeded `en` user: Settings shows both selectors; switching **Language** to Arabic flips
   the sidebar label to "المجموعات" immediately
6. Manual, inspector: `<html dir="rtl" lang="ar">`; the sidebar renders on the **right**
7. Manual: reload — Arabic persists (proves the profile round-tripped, not just local state)
8. Manual: force a `GET /api/groups` failure as an `ar` user (stop the DB) — `message` is Arabic and the
   response carries `Content-Language: ar`
9. Manual: switch **Notification language** without changing personal Language — UI stays English,
   confirming the two resolutions are independent
10. `grep -rE '\b(ml|mr|pl|pr|border-l|border-r|rounded-l|rounded-r|text-left|text-right)-' frontend/src --include=*.jsx`
    → zero, except any documented exception
11. `grep -rn 'before:left-\|before:right-' frontend/src` → zero

---

## Known incompleteness

**Arabic UI will not look finished after this spec, and that is the intended outcome.** The slice proves
the pipe; it does not pour anything through it.

Flipping `dir="rtl"` will expose layout problems the 70-class conversion cannot catch:

- Icon direction — chevrons, arrows, and the `ChevronDown`/`ChevronRight` in `dropdown-menu.jsx` and
  the sidebar point the wrong way in RTL
- `translate-x` in the `Reveal` motion component animates from the wrong side
- Absolutely-positioned elements using arbitrary `left-`/`right-` values
- The `Trash2` delete button positioned `right-3 top-3` on group cards
- Untranslated English strings sitting inside an RTL layout, which looks broken even though it is
  merely incomplete

The full page-by-page RTL pass, the Arabic font stack, and the Arabic typographic register are spec #3.

### Why the typographic register is a design problem, not a translation problem

Recorded here because it constrains #3 and is easy to miss until it looks wrong.

The dossier design language in `CLAUDE.md` rests on mono uppercase letterspaced labels —
`font-mono text-[0.6875rem] uppercase tracking-[0.25em]` on every kicker, button, nav item, and table
header. Against Arabic:

- **`uppercase` is a no-op.** Arabic has no letter case.
- **`tracking-[0.25em]` actively breaks Arabic.** Letterspacing severs the cursive joins between
  letters, rendering words as disconnected glyphs. Native readers see broken text, not styling.
- **None of the three fonts cover Arabic.** Inter, JetBrains Mono, and Cormorant Garamond have no
  Arabic glyphs — Cormorant especially, being a Garamond revival.

Spec #3 must define an Arabic register at the design-system level (the way editorial vs dossier
registers are defined), not let 18 pages improvise. Candidate faces: IBM Plex Sans Arabic (pairs with
Inter), Cairo, Tajawal.

---

## Risks

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Added `profiles` query on every authenticated request | High | Low | Single indexed PK lookup; measured, not hidden. Cacheable in the JWT later if it shows up in traces |
| Base-schema edit forces local DB resets | High | Low | Documented reset step; no production data |
| `handle_new_user()` edit breaks signup | Low | High | Existing signup path is covered by `tests/integration/auth.test.js`; verification step 5 exercises real signup |
| RTL exposes layout breakage that reads as regression | High | Low | Documented above as expected; `ar` is opt-in and defaults off |
| Deferring the library choice means rework | Medium | Low | `t()` call signature is the contract; swapping the implementation leaves call sites intact |
| Arabic-Indic numerals break table alignment | Medium | Medium | `ar-u-nu-latn` in data contexts, decided above |
| Two locale selectors confuse users | Medium | Low | Explicit labels; the notification selector names the channels it governs |
| Flash of English before the profile loads | Medium | Low | `localStorage` cache seeds the initial value |

## Follow-ups

- Specs #2, #3 per the decomposition table; #4 only if Arabic PDF reports turn out to be wanted
- Per-member notification delivery, if workspaces with mixed-language members become real
- Timezone as a `profiles` column — `Asia/Dubai` is currently hardcoded across `src/alerts/*` and
  `billingCron.js`
- Localized WhatsApp template names (Meta requires per-language template registration)
- `lang` attribute on individual elements when a page mixes languages (an Arabic UI showing English
  domain names) — helps screen readers and font fallback
