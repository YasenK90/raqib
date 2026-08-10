import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useAuth } from './AuthContext';
import { api } from '../lib/api';
import en from '../i18n/catalogs/en';
import ar from '../i18n/catalogs/ar';

// Mirrors src/i18n/index.js on the backend. No i18n library yet — that choice
// belongs in spec #3 with the real 133-string workload in hand. What matters
// here is the CALL SIGNATURE: t('some.key') is the contract, so swapping the
// implementation later leaves every call site intact.
const CATALOGS = { en, ar };
const SUPPORTED_LOCALES = ['en', 'ar'];
const DEFAULT_LOCALE = 'en';
const STORAGE_KEY = 'sentinel:locale';

const LocaleContext = createContext(null);

function readCachedLocale() {
  // Cached so an Arabic user does not see a flash of English while
  // /auth/me is in flight.
  try {
    const cached = localStorage.getItem(STORAGE_KEY);
    return SUPPORTED_LOCALES.includes(cached) ? cached : DEFAULT_LOCALE;
  } catch {
    return DEFAULT_LOCALE;
  }
}

export function LocaleProvider({ children }) {
  const { user, profile } = useAuth();

  // Read once at mount via a lazy state initialiser. This is a first-paint
  // fallback so an Arabic user does not see a flash of English while /auth/me
  // is in flight — not a source of truth, so it is never updated. (State
  // rather than a ref: this config forbids reading refs during render, which
  // is the right call — a ref read during render is not reactive.)
  const [cachedLocale] = useState(readCachedLocale);

  // A locale the user picked in this session. It outlives the request because
  // updateProfile does not refresh AuthContext, so profile.locale stays stale
  // until the next /auth/me. `basedOn` records the server value it was chosen
  // against, which is how a change from another device still wins: once the
  // server reports something different, the override no longer applies.
  const [override, setOverride] = useState(null);

  const serverLocale =
    user && SUPPORTED_LOCALES.includes(profile?.locale) ? profile.locale : null;

  // Derived, not synced. Resolving during render rather than in an effect
  // avoids a second render pass on every locale change, and means logout
  // (user -> null) falls back to English without an effect having to run.
  let locale;
  if (!user) {
    locale = DEFAULT_LOCALE;
  } else if (override && override.basedOn === serverLocale) {
    locale = override.value;
  } else {
    locale = serverLocale ?? cachedLocale;
  }

  const dir = locale === 'ar' ? 'rtl' : 'ltr';

  // Effects below only push state outward to things React does not own.

  // dir/lang belong on <html>, not a wrapper div: scrollbar placement, native
  // form control rendering, and text-selection behaviour all key off the root
  // element.
  useEffect(() => {
    document.documentElement.setAttribute('dir', dir);
    document.documentElement.setAttribute('lang', locale);
  }, [dir, locale]);

  // On logout the cache is cleared, otherwise an Arabic user's preference would
  // leak to whoever logs in next on the same browser.
  useEffect(() => {
    try {
      if (user) localStorage.setItem(STORAGE_KEY, locale);
      else localStorage.removeItem(STORAGE_KEY);
    } catch {
      /* storage unavailable — in-memory state is still correct */
    }
  }, [user, locale]);

  const setLocale = useCallback(
    async (next) => {
      if (!SUPPORTED_LOCALES.includes(next)) return;

      // Optimistic: the UI switches immediately and rolls back if the write
      // fails. A language toggle that lags a network round-trip feels broken.
      const restore = override;
      setOverride({ value: next, basedOn: serverLocale });

      try {
        await api.auth.updateProfile({ locale: next });
      } catch (err) {
        setOverride(restore);
        throw err;
      }
    },
    [override, serverLocale]
  );

  const t = useCallback((key, params = {}) => {
    const catalog = CATALOGS[locale] || CATALOGS[DEFAULT_LOCALE];
    let template = catalog[key];

    if (template === undefined && locale !== DEFAULT_LOCALE) {
      template = CATALOGS[DEFAULT_LOCALE][key];
    }
    if (template === undefined) {
      // Never throw, never return empty: a rendered key is ugly enough to get
      // noticed and fixed, where a blank is an invisible bug.
      console.warn(`[i18n] missing translation key: ${key}`);
      return key;
    }

    return template.replace(/\{(\w+)\}/g, (match, name) =>
      params[name] !== undefined ? String(params[name]) : match
    );
  }, [locale]);

  // Arabic has six plural forms, but the five counted strings in this UI
  // ("3 of 12 incidents", "1 domain") only ever need the unmarked form in
  // Arabic, and Arabic does not inflect these the way English does. Full
  // CLDR plural rules for five call sites would be dead weight.
  const plural = useCallback(
    (count, { one, other }) => (locale === 'en' && count === 1 ? one : other),
    [locale]
  );

  const value = useMemo(
    () => ({ locale, dir, setLocale, t, plural, supportedLocales: SUPPORTED_LOCALES }),
    [locale, dir, setLocale, t, plural]
  );

  return <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>;
}

export function useLocale() {
  const ctx = useContext(LocaleContext);
  if (!ctx) throw new Error('useLocale must be used within a LocaleProvider');
  return ctx;
}
