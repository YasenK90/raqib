// Arabic UI catalog.
//
// Arabic is a convenience locale, not co-primary (see the Positioning section
// of the spec). A key missing here falls back to English, then to the key
// itself — so a partial catalog degrades gracefully and Arabic coverage can
// land incrementally without gating anything.
//
// TYPOGRAPHY WARNING (spec #3 owns the fix): the dossier design language
// applies `uppercase` + `tracking-[0.25em]` to nav items, kickers, buttons and
// table headers. Arabic has no uppercase (the utility is a no-op) and
// letterspacing SEVERS Arabic letter joining, rendering words as disconnected
// glyphs. Native readers read that as broken text, not styling. Until spec #3
// defines an Arabic typographic register, expect these labels to look wrong.
export default {
  'nav.dashboard': 'لوحة التحكم',
  'nav.domains': 'النطاقات',
  'nav.incidents': 'الحوادث',
  'nav.groups': 'المجموعات',
  'nav.team': 'الفريق',
  'nav.billing': 'الفواتير',
  'nav.settings': 'الإعدادات',

  'settings.language.label': 'لغة العرض',
  'settings.language.help': 'تغيّر لغة الواجهة لحسابك فقط.',
  'settings.notificationLanguage.label': 'لغة التنبيهات',
  'settings.notificationLanguage.help':
    'لغة رسائل البريد وتنبيهات واتساب المُرسلة لمساحة العمل هذه. تبقى تقارير PDF بالإنجليزية.',
  'settings.language.saved': 'تم تحديث اللغة.',
  'settings.language.failed': 'تعذّر تحديث اللغة.',
};
