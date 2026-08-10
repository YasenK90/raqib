# Frontend i18n + Arabic RTL Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Translate every user-visible string in the Sentinel app UI through `t()`, and make Arabic render correctly — connected letterforms, appropriate typography, correct mixed-direction layout.

**Architecture:** Tracking values move from hardcoded Tailwind arbitrary values into CSS custom properties that a single `[dir="rtl"]` block overrides, so all 69 letterspacing usages flip without editing 32 files. Strings extract to two flat dot-keyed catalogs consumed by the existing hand-rolled `t()`. IBM Plex Sans Arabic is appended to the font stacks so Latin still resolves to Inter first.

**Tech Stack:** React 19, Vite 7, Tailwind CSS v4, `@fontsource`, Vitest + Testing Library (installed in Task 1 — the frontend currently has no test tooling).

## Global Constraints

- **Use the Tailwind v4 CSS-variable syntax `tracking-(--var)`.** *(Corrected 2026-08-10: this constraint originally claimed the older `tracking-[var(--x)]` form "does not work". That was asserted without testing and is wrong — both forms compile to `letter-spacing:var(--x)`, verified by building each against this repo and inspecting the emitted selectors. The parenthesis form is still the one to use, for v4 idiom and consistency, but the older form is not a silent failure.)*
- **Tailwind v4 minifies attribute selectors in the production build.** `[dir="rtl"]{--x:0}` is emitted, but greping `dist/` for the literal source text (with quotes and spaces) finds nothing and looks like the rule was stripped. Verify emitted CSS by grepping for the *declaration* (`tracking-kicker:0`), never the selector. Confirmed against a real build — all four probe rules survived.
- **Never letterspace Arabic.** Letterspacing severs Arabic letter joining; words render as disconnected glyphs that native readers see as broken text. This is the single most important rule in this plan.
- **`uppercase` is a no-op in Arabic** and must be neutralised under `[dir="rtl"]`.
- **The landing page (`frontend/src/pages/landing/`) stays English.** Do not translate it.
- **Do not modify** `contexts/AuthContext.jsx`, `lib/api.js`, `lib/supabase.js`, or `components/ProtectedRoute.jsx`. Business logic is out of scope; only presentation changes.
- **Arabic copy is drafted, not professionally translated.** Mark security-domain terms with `// REVIEW:` in `ar.js`. A native review pass is a prerequisite before customer exposure.
- **Missing Arabic keys fall back to English, then to the key itself.** This is existing behaviour in `LocaleContext.jsx:101-109` — do not change it. Partial Arabic coverage is acceptable and expected.
- **Numerals stay Western Arabic (`0-9`)** in both locales.
- Run all commands from `frontend/` unless stated otherwise.

---

### Task 1: Test infrastructure

The frontend has no test runner. Everything downstream needs one.

**Files:**
- Modify: `frontend/package.json`
- Create: `frontend/vitest.config.js`
- Create: `frontend/src/test/setup.js`
- Test: `frontend/src/test/sanity.test.js`

**Interfaces:**
- Consumes: nothing.
- Produces: `npm test` runs Vitest in jsdom with `@testing-library/jest-dom` matchers loaded. All later tasks rely on this.

- [ ] **Step 1: Install dev dependencies**

```bash
cd frontend
npm install -D vitest@^3 jsdom@^25 @testing-library/react@^16 @testing-library/jest-dom@^6
```

- [ ] **Step 2: Create the Vitest config**

Create `frontend/vitest.config.js`:

```js
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';

export default defineConfig({
  plugins: [react()],
  resolve: { alias: { '@': path.resolve(__dirname, './src') } },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/test/setup.js'],
  },
});
```

- [ ] **Step 3: Create the setup file**

Create `frontend/src/test/setup.js`:

```js
import '@testing-library/jest-dom/vitest';
```

- [ ] **Step 4: Add the test script**

In `frontend/package.json`, add to `"scripts"`:

```json
"test": "vitest run",
"test:watch": "vitest"
```

- [ ] **Step 5: Write a sanity test**

Create `frontend/src/test/sanity.test.js`:

```js
import { describe, it, expect } from 'vitest';

describe('test infrastructure', () => {
  it('runs and has jest-dom matchers', () => {
    const el = document.createElement('div');
    el.textContent = 'ok';
    expect(el).toHaveTextContent('ok');
  });
});
```

- [ ] **Step 6: Run it**

Run: `npm test`
Expected: PASS, 1 test.

- [ ] **Step 7: Commit**

```bash
git add frontend/package.json frontend/package-lock.json frontend/vitest.config.js frontend/src/test/
git commit -m "test(frontend): add vitest + testing-library infrastructure"
```

---

### Task 2: `plural()` helper

**Files:**
- Modify: `frontend/src/contexts/LocaleContext.jsx`
- Test: `frontend/src/contexts/LocaleContext.test.jsx`

**Interfaces:**
- Consumes: Task 1's test runner.
- Produces: `plural(count, { one, other }) → string`, exposed on the `useLocale()` context value alongside `locale`, `dir`, `setLocale`, `t`, `supportedLocales`. Task 6 uses it at five call sites.

**Why not a library:** the UI has five counted strings and one true English plural. Arabic's six-form plural system is real, but `other` is correct for the counts these five strings display, and 40KB of `react-i18next` buys nothing else this app uses.

- [ ] **Step 1: Write the failing test**

Create `frontend/src/contexts/LocaleContext.test.jsx`:

```jsx
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { LocaleProvider, useLocale } from './LocaleContext';

// AuthContext is a dependency of LocaleProvider; stub it so these tests
// exercise only locale behaviour.
vi.mock('./AuthContext', () => ({
  useAuth: () => ({ user: null, profile: null }),
}));
vi.mock('../lib/api', () => ({ api: { auth: { updateProfile: vi.fn() } } }));

function Probe() {
  const { plural, t } = useLocale();
  return (
    <>
      <span data-testid="one">{plural(1, { one: 'domain', other: 'domains' })}</span>
      <span data-testid="many">{plural(3, { one: 'domain', other: 'domains' })}</span>
      <span data-testid="zero">{plural(0, { one: 'domain', other: 'domains' })}</span>
      <span data-testid="key">{t('nav.dashboard')}</span>
      <span data-testid="missing">{t('no.such.key')}</span>
    </>
  );
}

describe('plural', () => {
  it('uses the singular for exactly 1 in English', () => {
    render(<LocaleProvider><Probe /></LocaleProvider>);
    expect(screen.getByTestId('one')).toHaveTextContent('domain');
    expect(screen.getByTestId('many')).toHaveTextContent('domains');
    expect(screen.getByTestId('zero')).toHaveTextContent('domains');
  });
});

describe('t fallback chain', () => {
  it('resolves a known key and echoes an unknown one', () => {
    render(<LocaleProvider><Probe /></LocaleProvider>);
    expect(screen.getByTestId('key')).toHaveTextContent('Dashboard');
    expect(screen.getByTestId('missing')).toHaveTextContent('no.such.key');
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `npm test -- LocaleContext`
Expected: FAIL — `plural is not a function`.

- [ ] **Step 3: Implement `plural`**

In `frontend/src/contexts/LocaleContext.jsx`, after the `t` definition (which ends at line 114):

```jsx
  // Arabic has six plural forms, but the five counted strings in this UI
  // ("3 of 12 incidents", "1 domain") only ever need the unmarked form in
  // Arabic, and Arabic does not inflect these the way English does. A full
  // CLDR plural implementation for five call sites would be dead weight.
  const plural = useCallback(
    (count, { one, other }) => (locale === 'en' && count === 1 ? one : other),
    [locale]
  );
```

Add `plural` to the memoised context value:

```jsx
  const value = useMemo(
    () => ({ locale, dir, setLocale, t, plural, supportedLocales: SUPPORTED_LOCALES }),
    [locale, dir, setLocale, t, plural]
  );
```

- [ ] **Step 4: Run the tests**

Run: `npm test -- LocaleContext`
Expected: PASS, 2 tests.

- [ ] **Step 5: Commit**

```bash
git add frontend/src/contexts/LocaleContext.jsx frontend/src/contexts/LocaleContext.test.jsx
git commit -m "feat(i18n): add plural() helper to locale context"
```

---

### Task 3: Arabic typographic register

The load-bearing task. Converts hardcoded letterspacing into variables and neutralises the Latin-only devices under RTL.

**Files:**
- Modify: `frontend/src/index.css`
- Modify: `frontend/src/components/ui/kicker.jsx`, `badge.jsx`, `button.jsx`, `table.jsx`, `tabs.jsx`, `toggle.jsx`, `sonner.jsx`, `alert.jsx`, `stat-card.jsx`, `empty-state.jsx`, `auth-shell.jsx`, `dossier-grid.jsx`
- Modify: `frontend/src/components/Layout.jsx`
- Test: `frontend/src/test/typography.test.js`

**Interfaces:**
- Consumes: nothing.
- Produces: CSS variables `--tracking-kicker` (0.25em), `--tracking-header` (0.2em), `--tracking-badge` (0.15em), `--tracking-button` (0.12em), all zeroed under `[dir="rtl"]`. Later tasks add no new hardcoded tracking.

- [ ] **Step 1: Write the failing test**

Create `frontend/src/test/typography.test.js`:

```js
import { describe, it, expect } from 'vitest';
import { readFileSync, globSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

describe('Arabic typographic register', () => {
  it('defines the four tracking variables and zeroes them under [dir=rtl]', () => {
    const css = readFileSync(resolve(root, 'index.css'), 'utf8');
    for (const v of ['kicker', 'header', 'badge', 'button']) {
      expect(css).toContain(`--tracking-${v}:`);
    }
    const rtlBlock = css.slice(css.indexOf('[dir="rtl"]'));
    expect(rtlBlock).toContain('--tracking-kicker: 0');
    expect(rtlBlock).toContain('text-transform: none');
  });

  it('leaves no hardcoded tracking- arbitrary values in ui primitives', () => {
    const files = globSync(resolve(root, 'components/ui/*.jsx'));
    const offenders = files.filter((f) =>
      /tracking-\[[0-9.]+em\]/.test(readFileSync(f, 'utf8'))
    );
    expect(offenders).toEqual([]);
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `npm test -- typography`
Expected: FAIL — variables not defined, and `ui/*.jsx` still contain `tracking-[0.15em]` etc.

- [ ] **Step 3: Add the variables to `index.css`**

In the `:root` block, after `--font-display` (currently line 55):

```css
  /* ── Letterspacing (script-dependent) ───────────────── */
  --tracking-kicker: 0.25em;   /* kickers, section labels */
  --tracking-header: 0.2em;    /* table headers */
  --tracking-badge:  0.15em;   /* badges, status chips */
  --tracking-button: 0.12em;   /* buttons, tabs, nav items */
```

- [ ] **Step 4: Add the RTL override block**

After the `@theme inline` block closes (currently around line 134), add:

```css
/* ══════════════════════════════════════════════════════════════════════
   Arabic typographic register

   Letterspacing SEVERS Arabic letter joining: a tracked Arabic word
   renders as disconnected glyphs, which native readers see as broken
   text rather than as styling. Uppercase has no meaning in Arabic
   script — the utility is a silent no-op.

   The hierarchy those devices carry in English is repaid in Arabic by
   weight, size, and the existing gold accent, all of which the design
   already owns.
   ══════════════════════════════════════════════════════════════════════ */
[dir="rtl"] {
  --tracking-kicker: 0;
  --tracking-header: 0;
  --tracking-badge: 0;
  --tracking-button: 0;
}

/* `uppercase` is a utility, not a value, so it cannot read a variable. */
[dir="rtl"] .uppercase {
  text-transform: none;
}

/* Kickers lose the density tracking gave them; one size step repays it. */
[dir="rtl"] .kicker-label {
  font-size: 0.75rem;
}
```

- [ ] **Step 5: Convert the primitives**

Replace every hardcoded arbitrary tracking value with its variable. Exact mapping:

| Current | Replacement |
|---|---|
| `tracking-[0.25em]` | `tracking-(--tracking-kicker)` |
| `tracking-[0.2em]` | `tracking-(--tracking-header)` |
| `tracking-[0.15em]` | `tracking-(--tracking-badge)` |
| `tracking-[0.12em]` | `tracking-(--tracking-button)` |

Run this to find every site:

```bash
grep -rn "tracking-\[" frontend/src/
```

Apply the mapping across all 69 usages. In `kicker.jsx`, also add the `kicker-label` class so the RTL size bump applies:

```jsx
// frontend/src/components/ui/kicker.jsx:8
"kicker-label flex items-center gap-4 font-mono text-[0.6875rem] font-semibold uppercase tracking-(--tracking-kicker) text-primary",
```

- [ ] **Step 6: Run the tests**

Run: `npm test -- typography`
Expected: PASS, 2 tests.

- [ ] **Step 7: Verify the build still compiles**

Run: `npm run build`
Expected: exit 0. If a `tracking-(--…)` class is malformed, Tailwind silently drops it — so also confirm the variable reaches the output. Grep the **declaration**, not the selector: v4 minifies `[dir="rtl"]` past recognition, so searching for the selector text yields a false negative.

```bash
grep -c "tracking-kicker" dist/assets/*.css   # utility + :root value
grep -c "tracking-kicker:0" dist/assets/*.css # the [dir=rtl] override
```
Expected: both ≥ 1. If the second is 0, the RTL block did not survive — check it sits outside `@theme`.

- [ ] **Step 8: Commit**

```bash
git add frontend/src/index.css frontend/src/components frontend/src/test/typography.test.js
git commit -m "feat(i18n): script-dependent letterspacing via CSS variables"
```

---

### Task 4: Arabic font stack

**Files:**
- Modify: `frontend/package.json`, `frontend/src/main.jsx`, `frontend/src/index.css`

**Interfaces:**
- Consumes: Task 3's `index.css` edits.
- Produces: Arabic codepoints resolve to IBM Plex Sans Arabic; Latin is unaffected.

- [ ] **Step 1: Install the font**

```bash
cd frontend
npm install @fontsource/ibm-plex-sans-arabic@^5.3.0
```

- [ ] **Step 2: Import the weights**

In `frontend/src/main.jsx`, alongside the existing `@fontsource` imports:

```js
import '@fontsource/ibm-plex-sans-arabic/400.css';
import '@fontsource/ibm-plex-sans-arabic/500.css';
import '@fontsource/ibm-plex-sans-arabic/600.css';
```

- [ ] **Step 3: Append to the font stacks**

In `frontend/src/index.css`, replace the three font declarations (currently lines 53-55). Order matters: Latin resolves to Inter/JetBrains first, and only codepoints those lack fall through to Arabic.

```css
  --font-sans: 'Inter', 'IBM Plex Sans Arabic', system-ui, sans-serif;
  --font-mono: 'JetBrains Mono', 'IBM Plex Sans Arabic', ui-monospace, monospace;
  --font-display: 'Cormorant Garamond', 'IBM Plex Sans Arabic', 'Georgia', serif;
```

- [ ] **Step 4: Build and record the bundle delta**

```bash
npm run build
```
Expected: exit 0. Note the CSS/asset size change in the commit message — three extra woff2 files.

- [ ] **Step 5: Commit**

```bash
git add frontend/package.json frontend/package-lock.json frontend/src/main.jsx frontend/src/index.css
git commit -m "feat(i18n): self-host IBM Plex Sans Arabic for Arabic glyphs"
```

---

### Task 5: Catalog expansion

**Files:**
- Modify: `frontend/src/i18n/catalogs/en.js`, `frontend/src/i18n/catalogs/ar.js`
- Test: `frontend/src/i18n/catalogs/catalogs.test.js`

**Interfaces:**
- Consumes: nothing.
- Produces: ~133 dot-keyed strings under the namespaces `nav. common. auth. settings. domains. incidents. clients. team. billing. invoices. admin. empty. errors.` — consumed by Task 6.

**Namespace rule:** `common.*` holds strings that appear on more than one page (Save, Cancel, Delete, Edit, Loading, Search, Confirm). Page-specific strings take their page's namespace. When unsure, prefer `common.*` — a duplicated string is worse than an over-general namespace.

- [ ] **Step 1: Write the failing test**

Create `frontend/src/i18n/catalogs/catalogs.test.js`:

```js
import { describe, it, expect } from 'vitest';
import en from './en';
import ar from './ar';

describe('catalogs', () => {
  it('has no Arabic key absent from English (English is the fallback source)', () => {
    const orphans = Object.keys(ar).filter((k) => !(k in en));
    expect(orphans).toEqual([]);
  });

  it('uses only known namespaces', () => {
    const allowed = /^(nav|common|auth|settings|domains|incidents|clients|team|billing|invoices|admin|empty|errors)\./;
    const bad = Object.keys(en).filter((k) => !allowed.test(k));
    expect(bad).toEqual([]);
  });

  it('never letterspaces or uppercases inside a string value', () => {
    // Casing and tracking are presentation, applied by CSS. A catalog value
    // that hardcodes them would bypass the Arabic register entirely.
    const shouty = Object.entries(en).filter(
      ([, v]) => typeof v === 'string' && v.length > 3 && v === v.toUpperCase()
    );
    expect(shouty).toEqual([]);
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `npm test -- catalogs`
Expected: **FAIL on the namespace test.** The current `en.js` has no `common.*`/`domains.*` keys, so the allowed-namespace regex passes trivially — but add one deliberately-wrong key first to prove the test bites:

```js
// add to en.js temporarily
'badnamespace.thing': 'x',
```

Re-run: the namespace test must FAIL naming `badnamespace.thing`. Remove the key, then proceed. A guard test that has never failed is not a guard.

- [ ] **Step 3: Extract every string**

Work through the 21 files. For each, find user-visible text and add a key.

Find candidates per file with:

```bash
grep -noE '>[A-Z][A-Za-z0-9 ,.'"'"'-]{3,60}<' frontend/src/pages/Domains.jsx
```

Also catch: `placeholder=`, `aria-label=`, `title=`, `toast.success(...)`, `toast.error(...)`, and string literals in `alt=`.

**Do not translate:** the `landing/` subdirectory, `console.*` messages, `data-testid` values, CSS class strings, or API field names.

Write English values into `en.js` and Arabic into `ar.js`, preserving the existing header comments in both files. Replace `en.js`'s scope comment (lines 6-10, which says only one string is translated) with:

```js
// SCOPE: full app UI (spec 2026-08-09-i18n-frontend-rtl-design.md).
// The landing page stays English — Arabic is a convenience locale.
// Namespaces: nav common auth settings domains incidents clients team
// billing invoices admin empty errors.
```

In `ar.js`, mark uncertain security terminology:

```js
  // REVIEW: "defacement" has no settled Arabic rendering — native review needed.
  'incidents.type.defacement': 'تشويه',
```

- [ ] **Step 4: Run the tests**

Run: `npm test -- catalogs`
Expected: PASS, 3 tests.

- [ ] **Step 5: Commit**

```bash
git add frontend/src/i18n/catalogs/
git commit -m "feat(i18n): expand en/ar catalogs to full app UI"
```

---

### Task 6: Wire pages to `t()`

**Files:**
- Modify: all 14 `frontend/src/pages/*.jsx`, 4 `frontend/src/pages/admin/*.jsx`, and `frontend/src/components/Layout.jsx`
- Test: `frontend/src/test/no-hardcoded-strings.test.js`

**Interfaces:**
- Consumes: `t` and `plural` from `useLocale()` (Tasks 2, 5).
- Produces: no user-visible hardcoded English outside `landing/`.

- [ ] **Step 1: Write the failing test**

Create `frontend/src/test/no-hardcoded-strings.test.js`:

```js
import { describe, it, expect } from 'vitest';
import { readFileSync, globSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

describe('no hardcoded user-visible strings', () => {
  it('finds none in pages or Layout', () => {
    const files = [
      ...globSync(resolve(root, 'pages/*.jsx')),
      ...globSync(resolve(root, 'pages/admin/*.jsx')),
      resolve(root, 'components/Layout.jsx'),
    ];

    const offenders = [];
    for (const file of files) {
      const src = readFileSync(file, 'utf8');
      // JSX text nodes starting with a capital letter and containing a space:
      // "Save Changes", "Workspace Name". Single words like "Save" are caught
      // by review, not by this heuristic — it favours precision over recall
      // to stay useful rather than noisy.
      const matches = src.match(/>\s*[A-Z][a-z]+ [A-Za-z ]{2,40}\s*</g) || [];
      if (matches.length) offenders.push(`${file}: ${matches.slice(0, 3).join(', ')}`);
    }
    expect(offenders).toEqual([]);
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `npm test -- no-hardcoded`
Expected: FAIL, listing many files.

- [ ] **Step 3: Convert each file**

For every page, add the hook and replace literals. Worked example — `Settings.jsx` already imports `useLocale` at line 3 and destructures at line 26, so only the JSX changes:

```jsx
// before
<CardTitle>Profile Information</CardTitle>
<Label htmlFor="name">Workspace Name</Label>
<Button type="submit">Save Changes</Button>

// after
<CardTitle>{t('settings.profileInformation')}</CardTitle>
<Label htmlFor="name">{t('settings.workspaceName')}</Label>
<Button type="submit">{t('common.saveChanges')}</Button>
```

For a page that does not yet use the hook, add:

```jsx
import { useLocale } from '../contexts/LocaleContext';
// ...inside the component:
const { t } = useLocale();
```

Admin pages are one level deeper: `import { useLocale } from '../../contexts/LocaleContext';`

**Layout nav** — `Layout.jsx:44-57` currently mixes a hardcoded `name` with an optional `key`. Give every entry a key and resolve it in the render, matching how `nav.groups` already works:

```jsx
const mainNav = [
  { key: 'nav.dashboard', path: '/dashboard', icon: LayoutDashboard },
  { key: 'nav.domains',   path: '/domains',   icon: Globe },
  { key: 'nav.incidents', path: '/incidents', icon: AlertTriangle },
  { key: 'nav.groups',    path: '/groups',    icon: FolderTree },
  { key: 'nav.team',      path: '/team',      icon: UserPlus },
  { key: 'nav.billing',   path: '/billing',   icon: CreditCard },
  { key: 'nav.settings',  path: '/settings',  icon: Settings },
];
```

`mainNav` is module scope and cannot call a hook, so `t(item.key)` is called inside the rendering component — the pattern already established for `nav.groups`.

**The five counted strings** use `plural`:

```jsx
// Domains.jsx:177 — before
{domains.length} domain{domains.length !== 1 ? 's' : ''}

// after
{domains.length} {plural(domains.length, { one: t('domains.unit.one'), other: t('domains.unit.other') })}
```

Apply the same at `Incidents.jsx:152`, `AdminIncidents.jsx:165`, `AdminDomains.jsx:160`, and the Team member count.

- [ ] **Step 4: Run the tests**

Run: `npm test`
Expected: PASS, all suites.

- [ ] **Step 5: Build and lint**

```bash
npm run build && npm run lint
```
Expected: both exit 0.

- [ ] **Step 6: Commit**

```bash
git add frontend/src/pages frontend/src/components/Layout.jsx frontend/src/test/no-hardcoded-strings.test.js
git commit -m "feat(i18n): route all app UI strings through t()"
```

---

### Task 7: Mixed-direction content

Domain URLs, email addresses, and invoice IDs are inherently LTR. Inside an RTL container the bidi algorithm displaces their punctuation — the bug visible today as `.Manage your workspace profile`.

**Files:**
- Modify: `frontend/src/pages/Domains.jsx`, `DomainDetail.jsx`, `Dashboard.jsx`, `Invoices.jsx`, `Team.jsx`, `Settings.jsx`, `frontend/src/pages/admin/AdminDomains.jsx`, `AdminWorkspaces.jsx`
- Test: `frontend/src/test/bidi.test.jsx`

**Interfaces:**
- Consumes: Task 6's translated pages.
- Produces: LTR-locked rendering for machine-readable user data.

- [ ] **Step 1: Write the failing test**

Create `frontend/src/test/bidi.test.jsx`:

```jsx
import { describe, it, expect } from 'vitest';
import { readFileSync, globSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

describe('mixed-direction content', () => {
  it('locks URL and email cells to LTR', () => {
    // Every file rendering a domain URL or email must opt that element out
    // of the surrounding RTL context, or the bidi algorithm moves its dots
    // and slashes to the wrong end.
    const files = [
      'pages/Domains.jsx',
      'pages/DomainDetail.jsx',
      'pages/Invoices.jsx',
      'pages/admin/AdminDomains.jsx',
    ].map((f) => resolve(root, f));

    const missing = files.filter((f) => !readFileSync(f, 'utf8').includes('dir="ltr"'));
    expect(missing).toEqual([]);
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `npm test -- bidi`
Expected: FAIL — no file contains `dir="ltr"`.

- [ ] **Step 3: Apply `dir="ltr"` to machine-readable data**

Pair it with `text-start` so alignment still follows reading direction:

```jsx
// Domain URL cell
<TableCell dir="ltr" className="text-start font-mono text-[0.8rem]">
  {domain.url}
</TableCell>

// Admin email
<span dir="ltr" className="text-start font-mono">{user.email}</span>
```

Apply to: the domain URL column (`Domains.jsx`, `AdminDomains.jsx`), the URL header in `DomainDetail.jsx`, invoice IDs and amounts in `Invoices.jsx`, member emails in `Team.jsx`, the admin email field in `Settings.jsx`, the Dashboard domain map cells, and workspace emails in `AdminWorkspaces.jsx`.

**Do not** apply it to translated prose — that is what the RTL container is for.

- [ ] **Step 4: Flip directional icons**

Chevrons and arrows point the wrong way under RTL. In `index.css`, after the RTL block from Task 3:

```css
/* Directional glyphs mirror; symbolic ones (globe, shield, gear) do not. */
[dir="rtl"] .icon-directional {
  transform: scaleX(-1);
}
```

Add `className="icon-directional"` to chevron/arrow icons used for navigation — pagination controls, the sidebar collapse chevron, and "back" arrows. Leave `TrendingUp`/`TrendingDown` alone: they encode magnitude, not direction.

- [ ] **Step 5: Run the tests**

Run: `npm test`
Expected: PASS, all suites.

- [ ] **Step 6: Commit**

```bash
git add frontend/src/pages frontend/src/index.css frontend/src/test/bidi.test.jsx
git commit -m "fix(i18n): lock machine-readable data to LTR inside RTL layout"
```

---

### Task 8: Visual verification

Automated tests cannot see whether Arabic letters join. This task is manual and is the reason the whole register exists.

**Files:** none — verification only.

**Interfaces:**
- Consumes: Tasks 1-7.
- Produces: a go/no-go on Arabic rendering.

- [ ] **Step 1: Start the app**

```bash
# from repo root, in separate terminals
npm run dev
cd frontend && npm run dev
```

Confirm exactly one Vite process (`pgrep -af vite`) — stacked dev servers on fallback ports have caused confusion in this repo before. The backend must be on `:3000` and Vite on `:5173`, because the API's CORS whitelist (`src/middleware/security.js`) only allows `FRONTEND_DEV_URL`.

- [ ] **Step 2: Check Arabic letter joining — the load-bearing check**

Log in, switch display language to Arabic in Settings, then inspect Dashboard, Domains, Settings, and Login.

**Pass:** Arabic words render as connected forms — `الإعدادات` as one joined word.
**Fail:** letters appear as separated glyphs — `ا ل إ ع د ا د ا ت`. If this happens, a `tracking-` value escaped Task 3. Find it with `grep -rn "tracking-\[" frontend/src/`.

- [ ] **Step 3: Check mixed direction**

On Domains, a URL like `https://example.com/path` must read left-to-right with its dots and slashes in place, inside the otherwise-RTL table.

- [ ] **Step 4: Check the 11px floor at 1x DPR**

In DevTools, emulate a non-retina display. Arabic at `text-[0.6875rem]` must stay legible; Arabic script carries more detail per glyph than Latin. If it is fragile, raise the floor for Arabic only:

```css
[dir="rtl"] .text-\[0\.6875rem\] { font-size: 0.75rem; }
```

- [ ] **Step 5: Check reduced motion and locale persistence**

Switch to Arabic, reload — Arabic persists. Log out and back in as an English user — no Arabic leaks (guarded by `LocaleContext.jsx:39-48`).

- [ ] **Step 6: Confirm fonts load locally**

DevTools Network, filter `font`. Expect `ibm-plex-sans-arabic` woff2 served from your own origin and **zero** requests to `fonts.googleapis.com`.

- [ ] **Step 7: Commit any fixes**

```bash
git add -A
git commit -m "fix(i18n): visual verification corrections"
```

---

### Task 9: Final gates

**Files:** none — verification only.

- [ ] **Step 1: Full suite**

```bash
cd frontend && npm test && npm run build && npm run lint
```
Expected: all pass, both builds exit 0.

- [ ] **Step 2: Grep gates**

```bash
# No hardcoded tracking left in primitives
grep -rn "tracking-\[" frontend/src/components/ui/ && echo "FAIL" || echo "PASS"

# Landing page untouched by i18n
grep -rn "useLocale" frontend/src/pages/landing/ && echo "FAIL" || echo "PASS"

# Logic boundary intact
git diff --name-only main -- frontend/src/contexts/AuthContext.jsx frontend/src/lib/api.js
# Expected: empty
```

- [ ] **Step 3: Confirm the backend is untouched**

```bash
git diff --stat main -- src/
```
Expected: empty. The backend's 117 error strings are spec #2 and out of scope; if this shows changes, scope leaked.

- [ ] **Step 4: Report coverage honestly**

Count `// REVIEW:` markers in `ar.js` and state the number in the final summary. These are the strings a native speaker must check before Arabic is shown to customers — the plan's own record that this ships drafted, not finished.

---

## Self-Review Notes

**Spec coverage:** register (Task 3), font (4), catalogs (5), wiring (6), bidi/icons/numerals (7), verification (8-9), plural decision (2). The spec's "no library" decision is realised by Task 2 rather than by an absent task.

**Known heuristic limits:** the hardcoded-string test in Task 6 matches multi-word capitalised JSX text only. Single words (`Save`) and attribute strings escape it — Step 3's per-file pass is what catches those, and the test guards against regression rather than proving completeness. Stated plainly so no one mistakes a green test for full coverage.

**Not automatable:** Arabic letter joining (Task 8 Step 2) and copy quality. Both are recorded as manual gates rather than silently dropped.
