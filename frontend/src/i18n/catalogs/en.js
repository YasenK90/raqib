// English UI catalog.
//
// Flat dot-keyed strings, mirroring the backend catalog shape in
// src/i18n/catalogs/en.js so the mental model is identical on both sides.
//
// SCOPE (spec 2026-07-28-i18n-foundation-design.md): this foundation slice
// translates exactly one visible string end to end — the Groups nav label —
// to prove the pipe from Postgres to pixel. The remaining ~133 UI strings are
// spec #3's job. Do not bulk-add keys here without that spec; a half-populated
// catalog is harder to reason about than an obviously minimal one.
export default {
  'nav.dashboard': 'Dashboard',
  'nav.domains': 'Domains',
  'nav.incidents': 'Incidents',
  'nav.groups': 'Groups',
  'nav.team': 'Team',
  'nav.billing': 'Billing',
  'nav.settings': 'Settings',

  'settings.language.label': 'Display language',
  'settings.language.help': 'Changes the interface language for your account only.',
  'settings.notificationLanguage.label': 'Notification language',
  'settings.notificationLanguage.help':
    'Language for incident emails and WhatsApp alerts sent to this workspace. PDF reports remain in English.',
  'settings.language.saved': 'Language updated.',
  'settings.language.failed': 'Failed to update language.',
};
