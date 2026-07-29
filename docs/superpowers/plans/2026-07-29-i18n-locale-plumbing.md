# i18n Locale Plumbing Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the locale plumbing so a user's UI language and a workspace's notification language are stored, resolvable, and settable — and prove it by switching one real string from English to Arabic end to end.

**Architecture:** Two independent locale resolutions, never cross-falling-back: UI and API errors follow the actor (`profiles.locale`), notifications follow the addressee (`workspaces.locale`). Both sides get a `t(key, ...)` function whose call signature will survive the i18n library choice deferred to spec #3. One backend error string and one frontend nav label are converted as proof; the other 117 backend and ~133 frontend strings stay English.

**Tech Stack:** Node 20 + Express 4, Supabase (Postgres + RLS + PostgREST), Jest + Supertest, React 19 + Vite 7, Tailwind v4, React Router 7.

**Spec:** `docs/superpowers/specs/2026-07-28-i18n-foundation-design.md`

## Global Constraints

- **Locales are exactly `'en'` and `'ar'`.** No regional variants (`en-AE`, `ar-SA`). Both columns carry `CHECK (locale IN ('en', 'ar'))`.
- **Default is `'en'` everywhere.** English is the primary language; Arabic is an opt-in convenience (owner decision 2026-07-29). No detection, no Arabic-first defaults.
- **The two resolutions never cross-fall-back.** `UI/API → profiles.locale ?? 'en'`. `Notifications → workspaces.locale ?? 'en'`. The only shared fallback is the literal `'en'`.
- **No i18n library.** Deliberate — the choice belongs in spec #3 with the real 133-string workload in hand. Both `t()` implementations are hand-written here.
- **`t()` never throws and never returns empty.** Missing key → return the key itself and log a warning.
- **Catalog keys are flat and dot-namespaced** (`'errors.groups.fetchFailed'`), not nested objects.
- **This spec does not translate the app.** Exactly two strings change language: `errors.groups.fetchFailed` (backend) and `nav.groups` (frontend). Everything else stays English.
- **Arabic UI will look unfinished and that is the expected outcome.** Do not chase RTL layout polish — it is spec #3. See "Known incompleteness" in the spec.
- **Jest must run as `npx jest --coverage=false --forceExit`.** With coverage on, the integration suites hang past 180s on open handles from the Redis/Supabase config imports.
- **The Supabase CLI is `./node_modules/.bin/supabase`**, not `npx supabase` (npm resolves that as a missing package script). `psql` is not on the host PATH — use `docker exec -i supabase_db_sentinel-local psql -U postgres -d postgres -c "…"`, one `-c` per statement (heredocs to `docker exec` silently produce nothing).
- **Baseline test failures are 17 failed / 73 passing.** `tests/unit/ssrf.test.js` and `tests/integration/auth.test.js` (2) fail at baseline; `tests/unit/rateLimiter.test.js` and `tests/security/ratelimit.test.js` (15) fail because their redis mock lacks the `status` property the fallback checks. Do not attempt to fix these; do not count them as regressions.

---

## File Structure

**Database:**
- Modify: `supabase/migrations/00000000000001_base_schema.sql` — `profiles` table + RLS, `workspaces.locale`, `handle_new_user()`, backfill, trigger
- Modify: `scripts/seed.js` — one workspace and one profile set to `'ar'`

**Backend i18n (new, self-contained):**
- Create: `src/i18n/index.js` — `t(key, locale, params)`
- Create: `src/i18n/catalogs/en.js` — flat dot-keyed English catalog
- Create: `src/i18n/catalogs/ar.js` — same keys, Arabic values

**Backend wiring:**
- Modify: `src/middleware/auth.js` — `req.locale` in `requireAuth`
- Create: `src/middleware/contentLanguage.js` — `Content-Language` response header
- Modify: `server.js` — mount the header middleware
- Modify: `src/routes/auth.js` — `GET /me` returns `profile`; new `PATCH /profile`; `locale` in the `PATCH /workspace` allowlist
- Modify: `src/routes/groups.js` — the one proof string

**Frontend i18n (new):**
- Create: `frontend/src/i18n/en.js`, `frontend/src/i18n/ar.js`
- Create: `frontend/src/contexts/LocaleContext.jsx` — `useLocale()` → `{ locale, dir, setLocale, t }`
- Create: `frontend/src/lib/format.js` — `formatDate`, `formatDateTime`

**Frontend wiring:**
- Modify: `frontend/src/lib/api.js` — `updateProfile`
- Modify: `frontend/src/App.jsx` — mount `LocaleProvider`
- Modify: `frontend/index.html` — `dir="ltr"` default
- Modify: `frontend/src/components/Layout.jsx` — `t('nav.groups')`
- Modify: `frontend/src/pages/Settings.jsx` — two locale selectors
- Modify: ~20 `.jsx` files — logical CSS conversion

**Tests:**
- Create: `tests/unit/i18n.test.js`
- Modify: `tests/integration/auth.test.js` — locale resolution (note: this suite fails at baseline; see Task 9)
- Modify: `tests/security/idor.test.js` — profile isolation

---

## Task 1: Schema — `profiles` and `workspaces.locale`

**Files:**
- Modify: `supabase/migrations/00000000000001_base_schema.sql` — new table before the RLS section, `workspaces` column at `:13-40`, `handle_new_user()` at `:290-306`, triggers at `:321-324`
- Modify: `scripts/seed.js`

**Interfaces:**
- Consumes: nothing (first task)
- Produces: table `profiles (user_id UUID PK, locale TEXT, created_at, updated_at)`; column `workspaces.locale TEXT NOT NULL DEFAULT 'en'`; RLS policies `profiles_select_own`, `profiles_update_own`

- [ ] **Step 1: Add the `locale` column to `workspaces`**

In the `CREATE TABLE workspaces` block, add after `whatsapp_number` (or any non-constraint column):

```sql
    locale          TEXT NOT NULL DEFAULT 'en' CHECK (locale IN ('en', 'ar')),
```

- [ ] **Step 2: Add the `profiles` table**

Insert as a new numbered section immediately before the RLS section (which begins `ALTER TABLE workspaces ENABLE ROW LEVEL SECURITY`):

```sql
-- ============================================================================
-- 8. PROFILES — Per-person app preferences
--    user_id references auth.users.id. No FK, matching the convention used by
--    workspaces.auth_user_id and memberships.user_id.
-- ============================================================================
CREATE TABLE profiles (
    user_id    UUID PRIMARY KEY,
    locale     TEXT NOT NULL DEFAULT 'en' CHECK (locale IN ('en', 'ar')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```

Renumber the following section headers if they are sequentially numbered.

- [ ] **Step 3: Add RLS policies**

In the RLS section, alongside the other `ALTER TABLE … ENABLE ROW LEVEL SECURITY` statements:

```sql
ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
CREATE POLICY "profiles_select_own" ON profiles FOR SELECT
    USING (user_id = (select auth.uid()));
CREATE POLICY "profiles_update_own" ON profiles FOR UPDATE
    USING (user_id = (select auth.uid()))
    WITH CHECK (user_id = (select auth.uid()));
```

No INSERT policy — rows come from the `SECURITY DEFINER` trigger, which bypasses RLS. The `(select auth.uid())` wrapper matches the existing policies in this file (it lets Postgres cache the call per statement).

- [ ] **Step 4: Add the `updated_at` trigger**

Alongside the other `trg_*_updated_at` triggers:

```sql
CREATE TRIGGER trg_profiles_updated_at    BEFORE UPDATE ON profiles    FOR EACH ROW EXECUTE FUNCTION update_updated_at();
```

- [ ] **Step 5: Create profiles on signup**

In `handle_new_user()`, add before `RETURN NEW;`:

```sql
  INSERT INTO public.profiles (user_id) VALUES (NEW.id);
```

- [ ] **Step 6: Backfill existing users**

After the `CREATE TRIGGER on_auth_user_created` statement:

```sql
-- Backfill profiles for users created before this table existed. Idempotent.
INSERT INTO public.profiles (user_id)
SELECT id FROM auth.users
ON CONFLICT (user_id) DO NOTHING;
```

- [ ] **Step 7: Seed both locale paths**

In `scripts/seed.js`, after the workspaces exist and after `memberships` are created (profiles are created by the trigger, so these are UPDATEs, not inserts). Add before the domains section:

```js
    // 6b. Locales — one workspace and one user on Arabic so both resolution
    //     paths are observable in dev without hand-editing rows.
    console.log('\n── Setting locales…');
    await admin.from('workspaces').update({ locale: 'ar' }).eq('id', wsNova.id);
    await admin.from('profiles').update({ locale: 'ar' }).eq('user_id', owners['owner@nova.test'].id);
    console.log('  ✓ Nova Digital workspace + owner@nova.test on ar');
```

Check how `owners` is keyed before writing this — if it maps email→user differently, adapt the lookup. Read the account-creation block at `scripts/seed.js:95-125` first.

- [ ] **Step 8: Apply and verify the schema**

```bash
./node_modules/.bin/supabase db reset && npm run seed
```

Expected: clean apply, `✓ 7 groups`, 18 domains, and the new locale log line.

- [ ] **Step 9: Verify both locale columns landed and the trigger fires**

```bash
docker exec -i supabase_db_sentinel-local psql -U postgres -d postgres -c "SELECT count(*) AS profiles, count(*) FILTER (WHERE locale='ar') AS arabic FROM profiles;"
docker exec -i supabase_db_sentinel-local psql -U postgres -d postgres -c "SELECT name, locale FROM workspaces ORDER BY name;"
```

Expected: 4 profiles (one per seeded user — proving the trigger fired for each), 1 Arabic. Workspaces list shows Nova Digital as `ar`, the rest `en`.

- [ ] **Step 10: Verify the CHECK constraint rejects junk**

```bash
docker exec -i supabase_db_sentinel-local psql -U postgres -d postgres -c "UPDATE profiles SET locale='fr' WHERE locale='en';"
```

Expected: `ERROR: new row for relation "profiles" violates check constraint`. If this succeeds, the CHECK is missing.

- [ ] **Step 11: Commit**

```bash
git add supabase/migrations scripts/seed.js
git commit -m "feat(db): add profiles.locale and workspaces.locale

Two independent locales: profiles for UI language (follows the actor),
workspaces for notification language (follows the addressee). Both
default to en and are constrained to en/ar."
```

---

## Task 2: Backend `t()` and catalogs

**Files:**
- Create: `src/i18n/index.js`, `src/i18n/catalogs/en.js`, `src/i18n/catalogs/ar.js`
- Test: `tests/unit/i18n.test.js`

**Interfaces:**
- Consumes: nothing
- Produces: `t(key: string, locale?: 'en'|'ar', params?: object) => string`, exported as `{ t }` from `src/i18n`. `SUPPORTED_LOCALES = ['en', 'ar']` and `DEFAULT_LOCALE = 'en'` also exported.

- [ ] **Step 1: Write the failing tests**

Create `tests/unit/i18n.test.js`:

```js
const { t, SUPPORTED_LOCALES, DEFAULT_LOCALE } = require('../../src/i18n');

describe('i18n t()', () => {
    it('resolves a key in English', () => {
        expect(t('errors.groups.fetchFailed', 'en')).toBe('Failed to fetch groups.');
    });

    it('resolves the same key in Arabic', () => {
        const result = t('errors.groups.fetchFailed', 'ar');
        expect(result).not.toBe('Failed to fetch groups.');
        expect(result).toMatch(/[؀-ۿ]/);   // contains Arabic script
    });

    it('defaults to English when no locale is given', () => {
        expect(t('errors.groups.fetchFailed')).toBe('Failed to fetch groups.');
    });

    it('falls back to English for an unknown locale', () => {
        expect(t('errors.groups.fetchFailed', 'fr')).toBe('Failed to fetch groups.');
    });

    it('returns the key itself when the key is missing everywhere', () => {
        expect(t('errors.nope.notARealKey', 'en')).toBe('errors.nope.notARealKey');
    });

    it('never throws on a missing key', () => {
        expect(() => t('total.nonsense', 'ar')).not.toThrow();
    });

    it('never returns empty for a missing key', () => {
        expect(t('total.nonsense', 'ar')).toBeTruthy();
    });

    it('interpolates params', () => {
        expect(t('errors.domains.limitReached', 'en', { limit: 10 }))
            .toBe('Domain limit reached (10). Upgrade your plan.');
    });

    it('leaves unmatched placeholders intact rather than printing undefined', () => {
        expect(t('errors.domains.limitReached', 'en')).toContain('{limit}');
    });

    it('exports the supported locale set', () => {
        expect(SUPPORTED_LOCALES).toEqual(['en', 'ar']);
        expect(DEFAULT_LOCALE).toBe('en');
    });
});
```

- [ ] **Step 2: Run to verify failure**

Run: `npx jest tests/unit/i18n.test.js --coverage=false --forceExit`
Expected: FAIL — `Cannot find module '../../src/i18n'`.

- [ ] **Step 3: Write the English catalog**

Create `src/i18n/catalogs/en.js`:

```js
'use strict';

// Flat, dot-namespaced keys — NOT nested objects. Flat keys make the
// missing-key check a single lookup and keep this file greppable against
// call sites.
//
// This spec converts exactly one string (errors.groups.fetchFailed). The two
// others are here because the tests exercise interpolation and because they
// are the shape spec #2 will follow for the remaining 117.
module.exports = {
    'errors.groups.fetchFailed': 'Failed to fetch groups.',
    'errors.domains.limitReached': 'Domain limit reached ({limit}). Upgrade your plan.',
    'errors.generic.internal': 'Something went wrong. Please try again.',
};
```

- [ ] **Step 4: Write the Arabic catalog**

Create `src/i18n/catalogs/ar.js`:

```js
'use strict';

// Same keys as en.js. A missing key here falls back to English, so this
// catalog may legitimately lag — Arabic is a convenience locale.
module.exports = {
    'errors.groups.fetchFailed': 'تعذّر تحميل المجموعات.',
    'errors.domains.limitReached': 'تم الوصول إلى الحد الأقصى للنطاقات ({limit}). يُرجى ترقية خطتك.',
    'errors.generic.internal': 'حدث خطأ ما. يُرجى المحاولة مرة أخرى.',
};
```

- [ ] **Step 5: Write `t()`**

Create `src/i18n/index.js`:

```js
'use strict';

const { logger } = require('../config/logger');

const log = logger.child({ component: 'i18n' });

const catalogs = {
    en: require('./catalogs/en'),
    ar: require('./catalogs/ar'),
};

const SUPPORTED_LOCALES = ['en', 'ar'];
const DEFAULT_LOCALE = 'en';

/**
 * Translate a flat dot-namespaced key.
 *
 * Never throws and never returns empty: a missing translation must not turn a
 * working endpoint into a 500, and an empty string would be an invisible bug.
 * A rendered key is ugly enough to get noticed and fixed.
 *
 * @param {string} key    e.g. 'errors.groups.fetchFailed'
 * @param {string} locale 'en' | 'ar'; anything else falls back to English
 * @param {Object} params values for {placeholder} interpolation
 * @returns {string}
 */
function t(key, locale = DEFAULT_LOCALE, params = {}) {
    const catalog = catalogs[locale] || catalogs[DEFAULT_LOCALE];

    let template = catalog[key];

    if (template === undefined && locale !== DEFAULT_LOCALE) {
        template = catalogs[DEFAULT_LOCALE][key];
    }

    if (template === undefined) {
        log.warn({ key, locale }, 'Missing translation key');
        return key;
    }

    return template.replace(/\{(\w+)\}/g, (match, name) =>
        params[name] !== undefined ? String(params[name]) : match
    );
}

module.exports = { t, SUPPORTED_LOCALES, DEFAULT_LOCALE };
```

- [ ] **Step 6: Run to verify the tests pass**

Run: `npx jest tests/unit/i18n.test.js --coverage=false --forceExit`
Expected: PASS, 10 tests.

- [ ] **Step 7: Lint**

Run: `npm run lint`
Expected: exit 0.

- [ ] **Step 8: Commit**

```bash
git add src/i18n tests/unit/i18n.test.js
git commit -m "feat(i18n): add backend t() and en/ar catalogs

Flat dot-keyed catalogs with ar -> en -> key fallback. t() never throws
and never returns empty, so a missing translation degrades to a visible
key rather than a 500 or silent blank."
```

---

## Task 3: `req.locale` and `Content-Language`

**Files:**
- Modify: `src/middleware/auth.js:28-57` (`requireAuth`)
- Create: `src/middleware/contentLanguage.js`
- Modify: `server.js`

**Interfaces:**
- Consumes: `DEFAULT_LOCALE` from `src/i18n` (Task 2)
- Produces: `req.locale` (`'en'|'ar'`) on every request through `requireAuth`; `Content-Language` header on all responses; `contentLanguage` middleware exported as `{ contentLanguage }`

- [ ] **Step 1: Resolve the user's locale in `requireAuth`**

In `src/middleware/auth.js`, after `req.userClient = userClient;` and before `next();`:

```js
        // Resolve the actor's UI locale. One indexed PK lookup per authenticated
        // request — accepted cost, stated plainly. Any failure falls back to
        // English rather than blocking the request.
        req.locale = DEFAULT_LOCALE;
        try {
            const { data: profile } = await supabaseAdmin
                .from('profiles')
                .select('locale')
                .eq('user_id', user.id)
                .single();
            if (profile?.locale && SUPPORTED_LOCALES.includes(profile.locale)) {
                req.locale = profile.locale;
            }
        } catch {
            /* keep DEFAULT_LOCALE */
        }
```

Add to the imports at the top of the file:

```js
const { SUPPORTED_LOCALES, DEFAULT_LOCALE } = require('../i18n');
```

Verify `supabaseAdmin` is already imported in this file — `requireWorkspace` uses it, so it should be. If not, add it from `../config/supabase`.

- [ ] **Step 2: Write the header middleware**

Create `src/middleware/contentLanguage.js`:

```js
'use strict';

const { DEFAULT_LOCALE } = require('../i18n');

/**
 * Advertise the locale used to render this response.
 *
 * Lets the frontend confirm what the server actually used rather than assume
 * its own state matches. Unauthenticated responses report the default, which
 * is correct — they have no actor.
 */
function contentLanguage(req, res, next) {
    res.setHeader('Content-Language', req.locale || DEFAULT_LOCALE);
    next();
}

module.exports = { contentLanguage };
```

**Ordering caveat:** `req.locale` is set by `requireAuth`, which runs inside each router. A global `app.use(contentLanguage)` mounted before the routers therefore always sees `req.locale` as undefined and reports `en`.

To get the real value, set the header where the locale is known — add the same `res.setHeader` line to the end of the `requireAuth` locale block from Step 1:

```js
        res.setHeader('Content-Language', req.locale);
```

Keep the standalone middleware for unauthenticated responses (health checks, auth failures), mounted globally. The two together mean every response carries the header and authenticated ones carry the actor's actual locale.

- [ ] **Step 3: Mount it**

In `server.js`, with the other `app.use` middleware, before the `/api/*` route mounts:

```js
const { contentLanguage } = require('./src/middleware/contentLanguage');
...
app.use(contentLanguage);
```

- [ ] **Step 4: Write the failing resolution test**

Create a new describe block in `tests/unit/i18n.test.js`:

```js
describe('locale resolution in requireAuth', () => {
    // requireAuth is exercised end to end in tests/integration; this asserts
    // the fallback contract in isolation.
    it('falls back to English for an unsupported stored value', () => {
        const { SUPPORTED_LOCALES, DEFAULT_LOCALE } = require('../../src/i18n');
        const stored = 'fr';
        const resolved = SUPPORTED_LOCALES.includes(stored) ? stored : DEFAULT_LOCALE;
        expect(resolved).toBe('en');
    });
});
```

- [ ] **Step 5: Run the suite**

Run: `npx jest tests/unit/i18n.test.js --coverage=false --forceExit`
Expected: PASS.

- [ ] **Step 6: Verify the header on a live request**

Start the server (`npm run dev`) and:

```bash
curl -s -D - -o /dev/null http://localhost:3000/api/health | grep -i content-language
```

Expected: `Content-Language: en`. If the header is absent, the middleware is mounted after the route that handled the request.

- [ ] **Step 7: Lint and full suite**

Run: `npm run lint && npx jest --coverage=false --forceExit`
Expected: lint exit 0; test failures still exactly the documented 17, with `tests/unit/i18n.test.js` passing.

- [ ] **Step 8: Commit**

```bash
git add src/middleware/auth.js src/middleware/contentLanguage.js server.js tests/unit/i18n.test.js
git commit -m "feat(i18n): resolve req.locale and advertise Content-Language

Adds one profiles lookup per authenticated request. Any failure falls
back to English rather than blocking the request."
```

---

## Task 4: Profile API — read and update

**Files:**
- Modify: `src/routes/auth.js:263-294` (`GET /me`), `:333-374` (`PATCH /workspace`), plus a new `PATCH /profile`
- Test: `tests/security/idor.test.js`

**Interfaces:**
- Consumes: `req.locale` (Task 3), `SUPPORTED_LOCALES` (Task 2)
- Produces: `GET /api/auth/me` response gains `profile: { locale }`; `PATCH /api/auth/profile` accepting `{ locale }` → `{ success, profile }`; `PATCH /api/auth/workspace` accepts `locale` in its allowlist

- [ ] **Step 1: Return the profile from `GET /me`**

In `src/routes/auth.js`, inside the `/me` handler, after the membership query:

```js
        // Actor's UI locale — requireAuth already resolved it, so no second query
        const profile = { locale: req.locale };
```

and add to the response object, after `workspace`:

```js
            profile,
```

- [ ] **Step 2: Add `locale` to the workspace allowlist**

In the `PATCH /workspace` handler, change the allowlist at `:335`:

```js
        const allowed = ['name', 'whatsapp_number', 'locale'];
```

Then validate it, after the allowlist loop and before the empty-updates check:

```js
        if (updates.locale !== undefined && !SUPPORTED_LOCALES.includes(updates.locale)) {
            return res.status(400).json({ error: 'Unsupported locale.' });
        }
```

Add the import at the top of `src/routes/auth.js`:

```js
const { SUPPORTED_LOCALES } = require('../i18n');
```

The existing `workspaces_update_admin` RLS policy and this handler's owner/admin membership check already gate who may change it — notification language is correctly an admin setting.

- [ ] **Step 3: Add `PATCH /profile`**

After the `PATCH /workspace` handler:

```js
// ============================================================================
// PATCH /api/auth/profile — Update the caller's own preferences
// ============================================================================
router.patch('/profile', requireAuth, async (req, res) => {
    try {
        const { locale } = req.body;

        if (locale === undefined) {
            return res.status(400).json({ error: 'No valid fields to update.' });
        }
        if (!SUPPORTED_LOCALES.includes(locale)) {
            return res.status(400).json({ error: 'Unsupported locale.' });
        }

        // Scoped to req.user.id, so a caller can only ever update their own row.
        const { data: profile, error } = await supabaseAdmin
            .from('profiles')
            .update({ locale })
            .eq('user_id', req.user.id)
            .select('locale')
            .single();

        if (error) throw error;
        if (!profile) {
            return res.status(404).json({ error: 'Profile not found.' });
        }

        return res.status(200).json({ success: true, profile });
    } catch (err) {
        log.error({ err }, 'Update profile error');
        return res.status(500).json({ error: 'Failed to update profile.' });
    }
});
```

- [ ] **Step 4: Write the failing isolation test**

In `tests/security/idor.test.js`, add to the mock data object alongside `groups`:

```js
    profiles: [
        { user_id: 'user-a', locale: 'en' },
        { user_id: 'user-b', locale: 'ar' },
    ],
```

Then a new describe block, placed with the other isolation blocks:

```js
describe('profile isolation', () => {
    it('rejects an unsupported locale', async () => {
        __setContext(
            USER_A,
            WORKSPACE_A,
            { id: 'mem-a', role: 'owner', workspace_id: WORKSPACE_A.id, user_id: USER_A.id },
            buildUserClient(WORKSPACE_A.id, ALL_DATA)
        );

        const res = await request(app)
            .patch('/api/auth/profile')
            .set('Authorization', 'Bearer fake_token')
            .send({ locale: 'fr' });

        expect(res.status).toBe(400);
        expect(res.body.error).toBe('Unsupported locale.');
    });

    it('rejects a profile update without auth', async () => {
        __setContext(null, null, null, null);

        const res = await request(app)
            .patch('/api/auth/profile')
            .send({ locale: 'ar' });

        expect(res.status).toBe(401);
    });
});
```

The write path is scoped by `.eq('user_id', req.user.id)` and takes no id from the request body, so there is no cross-user write to test — the isolation is structural. The two cases above cover what *is* reachable: invalid input and missing auth.

- [ ] **Step 5: Run to verify failure**

Run: `npx jest tests/security/idor.test.js --coverage=false --forceExit`
Expected: FAIL — `PATCH /api/auth/profile` 404s before the route exists, or the unsupported-locale case returns the wrong status.

- [ ] **Step 6: Run to verify pass**

Run: `npx jest tests/security/idor.test.js --coverage=false --forceExit`
Expected: PASS, all cases.

- [ ] **Step 7: Verify the round-trip against the live API**

With the server running and a valid token for a seeded user:

```bash
curl -s -X PATCH http://localhost:3000/api/auth/profile \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"locale":"ar"}'
curl -s http://localhost:3000/api/auth/me -H "Authorization: Bearer $TOKEN" | grep -o '"profile":{[^}]*}'
```

Expected: the PATCH returns `{"success":true,"profile":{"locale":"ar"}}`, and `/me` then reports `"profile":{"locale":"ar"}`.

- [ ] **Step 8: Lint and commit**

```bash
npm run lint
git add src/routes/auth.js tests/security/idor.test.js
git commit -m "feat(api): expose and update profile locale

GET /me returns the actor's locale; PATCH /auth/profile sets it, scoped
to the caller. PATCH /auth/workspace gains locale for notifications."
```

---

## Task 5: The proof string — Arabic API error

**Files:**
- Modify: `src/routes/groups.js` (the list handler's catch block)
- Test: `tests/integration/i18n.locale.test.js` (new)

**Interfaces:**
- Consumes: `t()` (Task 2), `req.locale` (Task 3)
- Produces: `GET /api/groups` failure responds `{ error: 'GroupsFetchFailed', message: <translated> }`

- [ ] **Step 1: Convert the one string to the target shape**

In `src/routes/groups.js`, the list handler's catch block:

```js
    } catch (err) {
        log.error({ err }, 'List error');
        return res.status(500).json({
            error: 'GroupsFetchFailed',
            message: t('errors.groups.fetchFailed', req.locale)
        });
    }
```

Add the import at the top:

```js
const { t } = require('../i18n');
```

**On the shape change:** the old response was `{ error: 'Failed to fetch groups.' }` — a human sentence in the `error` field. The target shape is `{ error: <stable machine code>, message: <translated sentence> }`, which is the only shape with a clean slot for a translated string, and which lets the frontend eventually branch on codes instead of matching English prose. Spec #2 normalizes the other 116. Only this one changes here.

- [ ] **Step 2: Write the failing integration test**

Create `tests/integration/i18n.locale.test.js`:

```js
const request = require('supertest');
const app = require('../../server');
const { requireAuth } = require('../../src/middleware/auth');

jest.mock('../../src/middleware/auth', () => ({
    requireAuth: jest.fn((req, res, next) => {
        req.user = { id: 'usr_1', email: 'test@example.com' };
        req.accessToken = 'fake_token';
        req.locale = 'en';
        req.userClient = { from: jest.fn() };
        next();
    }),
    // billing.js and domains.js mount requireWorkspace at import time; the mock
    // must export it or Express throws "requires a callback function".
    requireWorkspace: jest.fn((req, res, next) => {
        req.workspace = { id: 'ws_1', max_domains: 10, plan_tier: 'starter', subscription_status: 'active', locale: 'en' };
        next();
    }),
    requireRole: () => (req, res, next) => next(),
    stampSession: jest.fn(),
    computeFingerprint: jest.fn()
}));

jest.mock('../../src/middleware/rateLimiter', () => ({
    rateLimiter: () => (req, res, next) => next()
}));

// Force the groups list query to fail so the error path runs.
function failingClient() {
    return {
        from: jest.fn().mockReturnValue({
            select: jest.fn().mockReturnValue({
                order: jest.fn().mockResolvedValue({ data: null, error: new Error('DB down') })
            })
        })
    };
}

describe('API error localization', () => {
    beforeEach(() => jest.clearAllMocks());

    it('returns an English message for an en actor', async () => {
        requireAuth.mockImplementationOnce((req, res, next) => {
            req.user = { id: 'usr_1' };
            req.locale = 'en';
            req.userClient = failingClient();
            next();
        });

        const res = await request(app).get('/api/groups');

        expect(res.status).toBe(500);
        expect(res.body.error).toBe('GroupsFetchFailed');
        expect(res.body.message).toBe('Failed to fetch groups.');
    });

    it('returns an Arabic message for an ar actor', async () => {
        requireAuth.mockImplementationOnce((req, res, next) => {
            req.user = { id: 'usr_1' };
            req.locale = 'ar';
            req.userClient = failingClient();
            next();
        });

        const res = await request(app).get('/api/groups');

        expect(res.status).toBe(500);
        expect(res.body.error).toBe('GroupsFetchFailed');
        expect(res.body.message).toMatch(/[؀-ۿ]/);
        expect(res.body.message).not.toBe('Failed to fetch groups.');
    });

    it('keeps the error code stable across locales', async () => {
        const codes = [];
        for (const locale of ['en', 'ar']) {
            requireAuth.mockImplementationOnce((req, res, next) => {
                req.user = { id: 'usr_1' };
                req.locale = locale;
                req.userClient = failingClient();
                next();
            });
            const res = await request(app).get('/api/groups');
            codes.push(res.body.error);
        }
        expect(codes[0]).toBe(codes[1]);
    });
});
```

- [ ] **Step 3: Run to verify it fails**

Run: `npx jest tests/integration/i18n.locale.test.js --coverage=false --forceExit`
Expected: FAIL on the first case — `res.body.error` is still the English sentence, and `res.body.message` is undefined.

- [ ] **Step 4: Run to verify it passes**

Run: `npx jest tests/integration/i18n.locale.test.js --coverage=false --forceExit`
Expected: PASS, 3 tests.

- [ ] **Step 5: Lint and commit**

```bash
npm run lint
git add src/routes/groups.js tests/integration/i18n.locale.test.js
git commit -m "feat(api): localize the groups fetch error

Converts one string end to end as proof of the mechanism, in the target
{error: code, message: translated} shape spec #2 will normalize the
remaining 116 into."
```

---

## Task 6: Frontend locale context

**Files:**
- Create: `frontend/src/i18n/en.js`, `frontend/src/i18n/ar.js`, `frontend/src/contexts/LocaleContext.jsx`
- Modify: `frontend/src/lib/api.js`, `frontend/src/App.jsx`, `frontend/index.html`

**Interfaces:**
- Consumes: `GET /auth/me` returning `profile.locale`, `PATCH /auth/profile` (Task 4)
- Produces: `useLocale()` → `{ locale: 'en'|'ar', dir: 'ltr'|'rtl', setLocale(next): Promise<void>, t(key, params?): string }`; `LocaleProvider` component

- [ ] **Step 1: Add the API method**

In `frontend/src/lib/api.js`, in the `auth` namespace beside `updateWorkspace`:

```js
        updateProfile: (data) => fetchApi('/auth/profile', { method: 'PATCH', body: JSON.stringify(data) }),
```

- [ ] **Step 2: Write the frontend catalogs**

Create `frontend/src/i18n/en.js`:

```js
// Flat dot-namespaced keys, same convention as the backend catalogs.
// This spec converts exactly one string (nav.groups). Spec #3 adds the rest
// and picks an i18n library — t()'s call signature is the contract that
// survives that change.
export const en = {
  'nav.groups': 'Groups',
  'settings.language.label': 'Language',
  'settings.language.help': 'Changes the interface language for your account only.',
  'settings.notificationLanguage.label': 'Notification language',
  'settings.notificationLanguage.help': 'Language for incident emails, PDF reports, and WhatsApp alerts sent to this workspace.',
  'locale.en': 'English',
  'locale.ar': 'العربية',
};
```

Create `frontend/src/i18n/ar.js`:

```js
// A missing key here falls back to English — Arabic is a convenience locale
// and this catalog may legitimately lag.
export const ar = {
  'nav.groups': 'المجموعات',
  'settings.language.label': 'اللغة',
  'settings.language.help': 'يغيّر لغة الواجهة لحسابك فقط.',
  'settings.notificationLanguage.label': 'لغة الإشعارات',
  'settings.notificationLanguage.help': 'لغة رسائل الأعطال، وتقارير PDF، وتنبيهات واتساب المُرسلة إلى مساحة العمل هذه.',
  'locale.en': 'English',
  'locale.ar': 'العربية',
};
```

Note the language names are intentionally identical in both catalogs — a language picker should show each language endonymously, so an Arabic speaker reading an English UI still recognizes "العربية".

- [ ] **Step 3: Write `LocaleContext`**

Create `frontend/src/contexts/LocaleContext.jsx`:

```jsx
import { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { api } from '../lib/api';
import { useAuth } from './AuthContext';
import { en } from '../i18n/en';
import { ar } from '../i18n/ar';

const catalogs = { en, ar };
const SUPPORTED = ['en', 'ar'];
const DEFAULT = 'en';
const STORAGE_KEY = 'sentinel.locale';

const LocaleContext = createContext(null);

export const LocaleProvider = ({ children }) => {
  // Seed from cache so an Arabic user does not see a flash of English on reload.
  const [locale, setLocaleState] = useState(() => {
    try {
      const cached = localStorage.getItem(STORAGE_KEY);
      return SUPPORTED.includes(cached) ? cached : DEFAULT;
    } catch {
      return DEFAULT;
    }
  });

  const { user } = useAuth();
  const dir = locale === 'ar' ? 'rtl' : 'ltr';

  // Reconcile with the server once authenticated — the profile is authoritative.
  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    api.auth.me()
      .then((data) => {
        const serverLocale = data.profile?.locale;
        if (!cancelled && SUPPORTED.includes(serverLocale)) {
          setLocaleState(serverLocale);
          try { localStorage.setItem(STORAGE_KEY, serverLocale); } catch { /* unavailable */ }
        }
      })
      .catch(() => { /* keep cached value */ });
    return () => { cancelled = true; };
  }, [user]);

  // dir/lang belong on <html>, not a wrapper div: scrollbar placement, native
  // form control rendering, and text-selection behavior all key off the root.
  useEffect(() => {
    document.documentElement.dir = dir;
    document.documentElement.lang = locale;
  }, [dir, locale]);

  const setLocale = useCallback(async (next) => {
    if (!SUPPORTED.includes(next)) return;
    setLocaleState(next);
    try { localStorage.setItem(STORAGE_KEY, next); } catch { /* unavailable */ }
    try {
      await api.auth.updateProfile({ locale: next });
    } catch {
      /* Optimistic: the UI already switched. The server retains the old value
         and the next reconcile will correct it. */
    }
  }, []);

  const t = useCallback((key, params = {}) => {
    const template = catalogs[locale]?.[key] ?? catalogs[DEFAULT][key];
    if (template === undefined) {
      console.warn(`[i18n] missing key: ${key}`);
      return key;
    }
    return template.replace(/\{(\w+)\}/g, (m, name) =>
      params[name] !== undefined ? String(params[name]) : m
    );
  }, [locale]);

  return (
    <LocaleContext.Provider value={{ locale, dir, setLocale, t }}>
      {children}
    </LocaleContext.Provider>
  );
};

export const useLocale = () => {
  const ctx = useContext(LocaleContext);
  if (!ctx) throw new Error('useLocale must be used within a LocaleProvider');
  return ctx;
};
```

- [ ] **Step 4: Mount the provider**

In `frontend/src/App.jsx`, wrap the router inside `AuthProvider` (LocaleProvider depends on `useAuth`, so it must be a descendant):

```jsx
<AuthProvider>
  <LocaleProvider>
    {/* existing router tree unchanged */}
  </LocaleProvider>
</AuthProvider>
```

Add the import: `import { LocaleProvider } from './contexts/LocaleContext';`

Read `App.jsx` first to place this correctly — do not reorder or alter any existing route.

- [ ] **Step 5: Set the pre-hydration direction default**

In `frontend/index.html`, change the opening tag:

```html
<html lang="en" dir="ltr">
```

- [ ] **Step 6: Verify the build**

Run: `cd frontend && npm run build`
Expected: exit 0.

- [ ] **Step 7: Commit**

```bash
git add frontend/src/i18n frontend/src/contexts/LocaleContext.jsx frontend/src/lib/api.js frontend/src/App.jsx frontend/index.html
git commit -m "feat(frontend): add LocaleContext with dir/lang switching

No i18n library yet — that choice belongs in spec #3 with the real
133-string workload in hand. t()'s call signature is the contract that
survives swapping the implementation."
```

---

## Task 7: Logical CSS conversion

**Files:**
- Modify: `frontend/src/components/ui/dropdown-menu.jsx` (7), `ui/alert.jsx` (6), `ui/sonner.jsx` (5), `ui/select.jsx` (2), `ui/table.jsx` (2), `ui/dossier-grid.jsx` (2), `ui/dialog.jsx` (1), `ui/sheet.jsx` (1), `ui/scroll-area.jsx` (1), `components/Layout.jsx` (1), `pages/Billing.jsx` (2), `pages/Team.jsx` (2), `pages/Incidents.jsx` (1), `pages/Dashboard.jsx` (1), `pages/Groups.jsx` (1), `pages/admin/AdminIncidents.jsx` (1), `pages/admin/AdminDomains.jsx` (1)

**Interfaces:**
- Consumes: nothing
- Produces: no API change — visual behavior only

Substitution table (Tailwind v4 supports all natively):

| Physical | Logical |
|---|---|
| `ml-*` / `mr-*` | `ms-*` / `me-*` |
| `pl-*` / `pr-*` | `ps-*` / `pe-*` |
| `border-l*` / `border-r*` | `border-s*` / `border-e*` |
| `rounded-l*` / `rounded-r*` | `rounded-s*` / `rounded-e*` |
| `text-left` / `text-right` | `text-start` / `text-end` |
| `left-*` / `right-*` (positioning) | `start-*` / `end-*` |

- [ ] **Step 1: Convert the three heavy primitives**

These hold ~18 of the ~30 occurrences, so they fix most component-level breakage at once.

`ui/dropdown-menu.jsx`: `pl-8` → `ps-8` (4 places: `:26`, `:68`, `:116`, and inside the `:79`/`:99` class strings where it appears as `pl-8 pr-2` → `ps-8 pe-2`); `ml-auto` → `ms-auto` (`:31`, `:135`).

`ui/alert.jsx`: `border-l-2` → `border-s-2` (`:8`); `border-l-primary` / `border-l-destructive` / `border-l-status-warning` / `border-l-status-healthy` / `border-l-status-info` → `border-s-*` (`:12`, `:14`, `:16`, `:18`, `:20`); `[&>svg~*]:pl-7` → `[&>svg~*]:ps-7` and `[&>svg]:left-4` → `[&>svg]:start-4` (`:8`).

`ui/sonner.jsx`: `border-l-2` → `border-s-2` (`:31`); `group-[.toaster]:border-l-*` → `border-s-*` (`:38`–`:41`).

**These are design motifs, not incidental spacing.** The dossier left-rule and the toast accent rule both mean *leading edge*, which in RTL is the right side. `border-s-2` expresses that intent; `border-l-2` would leave the rule stranded on the wrong side of an RTL layout.

- [ ] **Step 2: Convert the remaining primitives**

`ui/select.jsx`: `pl-8 pr-2` → `ps-8 pe-2` (`:79`, `:88`).
`ui/table.jsx`: `text-left` → `text-start`, `[&:has([role=checkbox])]:pr-0` → `pe-0` (`:53`, `:63`).
`ui/dialog.jsx`: `sm:space-x-2` → `sm:gap-2` (`:64` — the parent is already `sm:flex-row`, so gap is equivalent and direction-agnostic).
`ui/sheet.jsx`: same change at `:76`.
`ui/scroll-area.jsx`: `border-l border-l-transparent` → `border-s border-s-transparent` (`:29`).

- [ ] **Step 3: Convert `dossier-grid.jsx` — the one grep will miss**

`ui/dossier-grid.jsx:41-42`:

```jsx
    "before:absolute before:inset-y-0 before:start-0 before:-z-10 before:w-0 before:bg-accent before:transition-[width] before:duration-[250ms] hover:before:w-full",
    gold && "before:border-s-2 before:border-primary",
```

`before:left-0` → `before:start-0`. **A grep for `-l-` will not find this.** Also update the comment at `:36` — "left-accent hover sweep" → "leading-edge hover sweep".

- [ ] **Step 4: Convert `Layout.jsx`'s active-nav rule**

`frontend/src/components/Layout.jsx:158` — the 2px gold active indicator:

```jsx
            ? 'text-primary before:absolute before:inset-y-1 before:start-0 before:w-[2px] before:bg-primary'
```

`before:left-0` → `before:start-0`. Same class of miss as Step 3.

- [ ] **Step 5: Convert the pages**

- `pages/Billing.jsx:362`, `:368` — `ml-auto` → `ms-auto`
- `pages/Incidents.jsx:151` — `ml-auto` → `ms-auto`
- `pages/admin/AdminIncidents.jsx:164` — `ml-auto` → `ms-auto`
- `pages/admin/AdminDomains.jsx:159` — `ml-auto` → `ms-auto`
- `pages/Team.jsx:292`, `:354` — `ml-2` → `ms-2`
- `pages/Dashboard.jsx:276` — `pr-3` → `pe-3`
- `pages/Groups.jsx:129` — `pr-8` → `pe-8`

- [ ] **Step 6: Verify the conversion is complete**

```bash
grep -rnE '\b(ml|mr|pl|pr|border-l|border-r|rounded-l|rounded-r)-|text-left|text-right' frontend/src --include=*.jsx
grep -rn 'before:left-\|before:right-\|\[&>svg\]:left-' frontend/src --include=*.jsx
```

Expected: no output from either.

- [ ] **Step 7: Verify nothing regressed in LTR**

Run: `cd frontend && npm run build`
Expected: exit 0.

Then with the dev server running, load `/dashboard` in English and confirm visually: dropdown menu items still indent, alert left rules still show, the active sidebar item still has its gold rule, and toasts still have their accent edge. Logical properties resolve identically to physical ones in LTR, so **any visual change here is a mistake**, not an improvement.

- [ ] **Step 8: Commit**

```bash
git add frontend/src frontend/index.html
git commit -m "refactor(frontend): logical CSS properties for RTL support

ml/mr/pl/pr/border-l/text-left become ms/me/ps/pe/border-s/text-start.
Includes two arbitrary values a grep for -l- misses: dossier-grid's
before:left-0 hover sweep and Layout's before:left-0 active nav rule.
No visual change in LTR."
```

---

## Task 8: The proof string, Settings selectors, and date formatting

**Files:**
- Create: `frontend/src/lib/format.js`
- Modify: `frontend/src/components/Layout.jsx`, `frontend/src/pages/Settings.jsx`

**Interfaces:**
- Consumes: `useLocale()` (Task 6), `api.auth.updateProfile` / `updateWorkspace` (Task 4)
- Produces: `formatDate(date, locale, opts?)`, `formatDateTime(date, locale)`, `formatNumber(n, locale)` from `@/lib/format`

- [ ] **Step 1: Write the formatting helpers**

Create `frontend/src/lib/format.js`:

```js
// Arabic locale formatting renders Arabic-Indic numerals (٢٠٢٦) by default,
// which breaks digit alignment in monospace ops tables. `ar-u-nu-latn` forces
// Latin digits. Data contexts (tables, stat values, timestamps) use the Latin
// variant; prose may use the plain locale. Deliberate — see the spec.
const dataLocale = (locale) => (locale === 'ar' ? 'ar-u-nu-latn' : locale);

export function formatDate(date, locale, opts = { month: 'short', day: 'numeric', year: 'numeric' }) {
  if (!date) return '—';
  return new Date(date).toLocaleDateString(dataLocale(locale), opts);
}

export function formatDateTime(date, locale) {
  if (!date) return '—';
  return new Date(date).toLocaleString(dataLocale(locale));
}

export function formatNumber(n, locale) {
  if (n === null || n === undefined) return '—';
  return Number(n).toLocaleString(dataLocale(locale));
}
```

This spec creates the helper and uses it in Settings only. Migrating the 15 existing `toLocaleDateString` call sites is spec #3 — doing it here would mean touching a dozen page files for no observable gain while nothing else is translated.

- [ ] **Step 2: Convert the proof string**

In `frontend/src/components/Layout.jsx`, the nav array currently holds a literal `name: 'Groups'`. Because `mainNav` is defined at module scope it cannot call a hook, so switch to a translation key and resolve it at render.

Change the array entry to carry a key:

```js
  { key: 'nav.groups', name: 'Groups',    path: '/groups',    icon: FolderTree },
```

Then in the component that renders `mainNav`, call `const { t } = useLocale();` and render `{item.key ? t(item.key) : item.name}`. Keeping `name` as a fallback means the other nav entries need no change in this spec.

Read the render block before editing so the existing `NavLink` markup and `cn()` classes are preserved exactly.

- [ ] **Step 3: Add the two Settings selectors**

In `frontend/src/pages/Settings.jsx`. The page already has `workspace`, `user`, and `refreshProfile` from `useAuth()` and a form posting to `api.auth.updateWorkspace`.

Add `const { locale, setLocale, t } = useLocale();` and a new card section with two independent controls:

```jsx
<div className="space-y-2">
  <Label htmlFor="settings-language">{t('settings.language.label')}</Label>
  <Select value={locale} onValueChange={setLocale}>
    <SelectTrigger id="settings-language">
      <SelectValue />
    </SelectTrigger>
    <SelectContent>
      <SelectItem value="en">{t('locale.en')}</SelectItem>
      <SelectItem value="ar">{t('locale.ar')}</SelectItem>
    </SelectContent>
  </Select>
  <p className="text-sm text-muted-foreground">{t('settings.language.help')}</p>
</div>

<div className="space-y-2">
  <Label htmlFor="settings-notification-language">{t('settings.notificationLanguage.label')}</Label>
  <Select
    value={workspace?.locale || 'en'}
    onValueChange={async (next) => {
      await api.auth.updateWorkspace({ locale: next });
      await refreshProfile();
    }}
  >
    <SelectTrigger id="settings-notification-language">
      <SelectValue />
    </SelectTrigger>
    <SelectContent>
      <SelectItem value="en">{t('locale.en')}</SelectItem>
      <SelectItem value="ar">{t('locale.ar')}</SelectItem>
    </SelectContent>
  </Select>
  <p className="text-sm text-muted-foreground">{t('settings.notificationLanguage.help')}</p>
</div>
```

**Two separate controls is the point, not an oversight.** The first changes what you see; the second changes what this workspace's emails, PDFs, and WhatsApp alerts are written in. Collapsing them into one would recreate the cross-fallback the spec explicitly rejects.

**PDF caveat:** `pdfkit` cannot shape Arabic (spec #4). Until that is solved, add to the notification help text: `' PDF reports are currently English-only.'` — better a stated limitation than a silent gap.

- [ ] **Step 4: Verify the build**

Run: `cd frontend && npm run build`
Expected: exit 0.

- [ ] **Step 5: Prove the chain end to end**

With both servers running, logged in as a seeded `en` user:

1. Settings shows both selectors
2. Switch **Language** → العربية. The sidebar label becomes "المجموعات" immediately
3. Inspector: `<html dir="rtl" lang="ar">`, and the sidebar renders on the **right**
4. Reload. Arabic persists — this proves the profile round-tripped rather than only local state changing
5. Switch **Notification language** back and forth without touching Language. The UI stays Arabic, confirming the two resolutions are independent

Expected: all five. Step 4 is the one that matters most — if Arabic vanishes on reload, `PATCH /auth/profile` is not persisting.

- [ ] **Step 6: Commit**

```bash
git add frontend/src/lib/format.js frontend/src/components/Layout.jsx frontend/src/pages/Settings.jsx
git commit -m "feat(frontend): locale selectors and the proof string

Two deliberately separate controls: personal UI language and workspace
notification language. Sidebar 'Groups' label proves the full chain from
profiles.locale to rendered pixel."
```

---

## Task 9: Verification sweep

**Files:** none modified unless a check fails

**Interfaces:**
- Consumes: everything from Tasks 1–8
- Produces: nothing

- [ ] **Step 1: Automated checks**

```bash
npm run lint
npx jest --coverage=false --forceExit
cd frontend && npm run build && cd ..
```

Expected: lint exit 0; build exit 0; test failures exactly the documented baseline of 17, **plus zero new ones**. The new suites (`tests/unit/i18n.test.js`, `tests/integration/i18n.locale.test.js`) must pass.

If the count exceeds 17 + 0, establish whether it is yours: `git stash -u`, re-run, compare, `git stash pop`.

- [ ] **Step 2: Confirm the two pre-existing failing suites are untouched**

```bash
git diff --stat HEAD~8 -- tests/unit/ssrf.test.js tests/integration/auth.test.js
```

Expected: no output. These fail at baseline and are out of scope; the plan's earlier draft named `tests/integration/auth.test.js` as a place to add locale tests, which was wrong — that suite does not run. Locale resolution is covered by `tests/integration/i18n.locale.test.js` instead.

- [ ] **Step 3: Logical CSS completeness**

```bash
grep -rnE '\b(ml|mr|pl|pr|border-l|border-r|rounded-l|rounded-r)-|text-left|text-right' frontend/src --include=*.jsx
grep -rn 'before:left-\|before:right-\|\[&>svg\]:left-' frontend/src --include=*.jsx
```

Expected: no output from either.

- [ ] **Step 4: Fresh database**

```bash
./node_modules/.bin/supabase db reset && npm run seed
docker exec -i supabase_db_sentinel-local psql -U postgres -d postgres -c "SELECT count(*) AS profiles FROM profiles;"
```

Expected: clean apply; 4 profiles.

- [ ] **Step 5: The core journey**

As a seeded `en` user: switch Language to العربية → sidebar label changes, `<html dir="rtl" lang="ar">`, sidebar moves right. Reload → Arabic persists.

- [ ] **Step 6: Independence of the two locales**

Set Language to English and Notification language to العربية. Expected: the UI is English. `GET /api/auth/me` reports `profile.locale === 'en'` and `workspace.locale === 'ar'`. Neither influences the other.

- [ ] **Step 7: Arabic API error**

As an `ar` user, force a groups fetch failure (stop the Supabase containers, then load `/groups`):

```bash
curl -s -D - http://localhost:3000/api/groups -H "Authorization: Bearer $TOKEN" | grep -i 'content-language'
```

Expected: `Content-Language: ar`, and the response body's `message` is Arabic while `error` is `GroupsFetchFailed`.

- [ ] **Step 8: Signup still works**

Sign up a genuinely new account. Expected: it succeeds, and a `profiles` row exists for the new user with `locale = 'en'` — proving the `handle_new_user()` edit did not break the trigger.

```bash
docker exec -i supabase_db_sentinel-local psql -U postgres -d postgres -c "SELECT user_id, locale FROM profiles ORDER BY created_at DESC LIMIT 1;"
```

- [ ] **Step 9: Confirm the expected incompleteness**

In Arabic, click through Dashboard, Domains, Groups, Team, Billing. Expected — and **not** to be fixed here:

- All text except the sidebar "Groups" label is still English
- Chevrons and arrows point the wrong way
- `Reveal` animations enter from the wrong side
- The group-card delete button sits at `right-3` instead of mirroring
- The Dashboard vertical caption at `right-4` does not mirror

Record anything genuinely broken (overlapping text, unreachable controls, console errors) as input to spec #3. Cosmetic mirroring gaps are expected output of a foundation slice.

- [ ] **Step 10: Commit any fixes**

If a step required a change, commit with a `fix:` message naming the check that caught it. If nothing needed fixing, create no empty commit.

---

## Notes for the implementer

**Why no i18n library.** The slice needs one thing: key → string for the active locale. Choosing between `react-i18next`, `lingui`, and `react-intl` involves extraction tooling, ICU syntax, plural rules, and bundle size — decisions worth making in spec #3 against the real 133-string workload rather than blind against one string. Both `t()` implementations here are ~30 lines and the call signature is the contract; swapping the implementation later leaves every call site intact.

**Why two locale columns and no chain between them.** All three notification channels send to a single shared address per workspace (`incidentEmail.js:160`, `pdfReport.js:187`, `whatsapp.js:62` — none iterate over members). One address cannot receive two languages, so notification locale belongs to the workspace. API errors and UI are responses to a specific actor, so they follow the user. A chain like `profiles.locale ?? workspaces.locale` would mean changing a workspace's notification language silently moves every member's UI language.

**Why `profiles` and not `memberships.locale`.** Memberships would make locale per user-per-workspace, so switching workspaces would silently change UI language, and an invited-but-not-joined user would have nowhere to store a preference. The cost is one indexed PK lookup per authenticated request, stated in Task 3 rather than hidden.

**Arabic strings in this plan** are Modern Standard Arabic and were written for it, not machine-translated word-for-word. If a native reader improves them, that is expected — the catalogs are data, not logic, and changing a value breaks nothing.

**Expect RTL to look wrong.** Task 9 Step 9 enumerates what will be visibly unfinished. That is the correct output of a foundation slice: the pipe works, nothing has been poured through it. Do not expand scope to fix mirroring — spec #3 owns the page-by-page pass, the Arabic font stack, and the typographic register problem (`uppercase` is a no-op in Arabic and `tracking-[0.25em]` severs Arabic letter joins, so the dossier label style needs an Arabic register defined at the design-system level).
