// Shared locale-aware date/time formatting.
//
// Two systems shipped before this existed: hardcoded 'en-US' in some pages and
// browser-locale toLocaleString() in others, so an Arabic user could see
// "Oct 26, 2026" and ٢٦‏/١٠‏/٢٠٢٦ on the same screen. Every surface now goes
// through here with the locale from useLocale().
//
// Formatting only: callers keep their own null/placeholder handling, because
// "never" or "—" is a domain decision, not a formatting one.

const toBcp47 = (locale) => (locale === 'ar' ? 'ar' : 'en-US');

/**
 * @param {string} iso
 * @param {string} locale — from useLocale()
 * @param {{ month?: 'short'|'long', withYear?: boolean }} [opts] — chart axes
 *   pass withYear:false to keep per-point labels narrow
 */
export function formatDate(iso, locale = 'en', opts = {}) {
  const { month = 'short', withYear = true } = opts;
  return new Date(iso).toLocaleDateString(toBcp47(locale), {
    ...(withYear ? { year: 'numeric' } : {}),
    month,
    day: 'numeric',
  });
}

export function formatDateTime(iso, locale = 'en') {
  return new Date(iso).toLocaleString(toBcp47(locale), {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/**
 * Relative time for feed-style surfaces. Buckets are full interpolated strings
 * because Arabic puts the preposition first — "قبل X" — so a number plus a
 * suffix cannot be shared across locales. `t` comes from useLocale().
 */
export function relativeTime(iso, t) {
  const diff = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return t('common.justNow');
  if (mins < 60) return t('common.minutesAgo', { n: mins });
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return t('common.hoursAgo', { n: hrs });
  return t('common.daysAgo', { n: Math.floor(hrs / 24) });
}
