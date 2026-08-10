// Arabic UI catalog — Modern Standard Arabic.
//
// Keys mirror en.js exactly. A missing key falls back to English rather than
// rendering the raw key (see t() in ../index.js), so a partial translation
// degrades to a bilingual UI instead of a broken one.
//
// CONVENTIONS
// • Register: MSA, formal but not stiff — this is an operations console, and
//   operators read it under time pressure.
// • Imperatives are second-person masculine singular (احفظ, ألغِ), the
//   conventional neutral form for Arabic UI copy.
// • Latin technical tokens stay Latin: SSL, WhatsApp, PDF, URL. Transliterating
//   these ("إس إس إل") helps nobody — operators know them in Latin, and they
//   also appear that way in certificate errors and vendor dashboards.
// • Digits stay Western (0-9), matching the mono data cells and the numbers in
//   the API payloads operators cross-reference.
//
// REVIEW markers flag choices a native security reviewer should settle. They
// are genuine terminology forks, not filler — each names the alternative.
export default {
  // ── Navigation ──────────────────────────────────────────────────────
  'nav.dashboard': 'لوحة التحكم',
  'nav.domains': 'النطاقات',
  'nav.incidents': 'الحوادث',
  'nav.groups': 'المجموعات',
  'nav.team': 'الفريق',
  'nav.billing': 'الفواتير',
  'nav.settings': 'الإعدادات',
  'nav.section.monitor': 'المراقبة',
  'nav.section.admin': 'الإدارة',
  'nav.openMenu': 'فتح القائمة',
  'nav.signOut': 'تسجيل الخروج',

  // ── Shared vocabulary ───────────────────────────────────────────────
  'common.save': 'حفظ',
  'common.saveChanges': 'حفظ التغييرات',
  'common.cancel': 'إلغاء',
  'common.delete': 'حذف',
  'common.edit': 'تعديل',
  'common.view': 'عرض',
  'common.done': 'تم',
  'common.close': 'إغلاق',
  'common.search': 'بحث',
  'common.loading': 'جارٍ التحميل',
  'common.error': 'خطأ',
  'common.success': 'تم بنجاح',
  'common.failed': 'فشل',
  'common.status': 'الحالة',
  'common.type': 'النوع',
  'common.plan': 'الخطة',
  'common.actions': 'الإجراءات',
  'common.optional': 'اختياري',
  'common.yes': 'نعم',
  'common.no': 'لا',
  'common.email': 'البريد الإلكتروني',
  'common.password': 'كلمة المرور',
  'common.phone': 'الهاتف',
  'common.notes': 'ملاحظات',
  'common.saved': 'تم الحفظ',
  'common.saving': 'جارٍ الحفظ…',
  'common.language': 'اللغة',
  'common.previousPage': 'الصفحة السابقة',
  'common.nextPage': 'الصفحة التالية',
  'common.fetchFailed': 'فشل تحميل البيانات',

  // ── Auth ────────────────────────────────────────────────────────────
  'auth.signIn': 'تسجيل الدخول',
  'auth.signingIn': 'جارٍ تسجيل الدخول…',
  'auth.signUp': 'إنشاء حساب',
  'auth.signingUp': 'جارٍ إنشاء الحساب…',
  'auth.forgotPasswordLink': 'نسيت كلمة المرور؟',
  'auth.continueWithGoogle': 'المتابعة باستخدام Google',
  'auth.or': 'أو',
  'auth.noAccount': 'ليس لديك حساب؟',
  'auth.haveAccount': 'لديك حساب بالفعل؟',
  'auth.signInFailed': 'فشل تسجيل الدخول',
  'auth.googleFailed': 'فشل تسجيل الدخول باستخدام Google',
  'auth.signupFailed': 'فشل إنشاء الحساب',
  'auth.passwordResetDone':
    'تم إعادة تعيين كلمة المرور. يمكنك تسجيل الدخول باستخدام كلمة المرور الجديدة.',
  // Hero headline splits across two lines in the layout, so it is two keys.
  // Arabic reads right-to-left but the line order is unchanged — first key
  // is still the first line.
  'auth.hero.headlineA': 'كل موقع تديره،',
  'auth.hero.headlineB': 'تحت مراقبة مستمرة.',
  'auth.hero.sub':
    'كشف فوري للتشويه، ومراقبة للتوافر، وتتبّع لشهادات SSL — لموقع واحد أو لألف، سواء كانت مواقعك أو مواقع عملائك أو مواقع مؤسستك.',
  'auth.kicker.enlist': 'انضم',
  'auth.signupHero.headlineA': 'ابدأ تشغيل',
  'auth.signupHero.headlineB': 'منظومة المراقبة الخاصة بك.',
  'auth.signupHero.sub':
    'تُكتشف معظم عمليات التشويه بعد أيام من حدوثها. كن من يكتشفها في دقائق، لا في أيام.',
  'auth.passwordTooShort': 'يجب أن تتكون كلمة المرور من 8 أحرف على الأقل.',
  'auth.sendResetFailed': 'فشل إرسال رابط الإعادة',
  // {email} is user data and renders LTR inside the Arabic sentence; the
  // element carries dir="ltr" so the bidi algorithm keeps its dots in place.
  'auth.resetSentTo':
    'إذا كان هناك حساب مرتبط بـ {email}، فستصلك رسالة تحتوي على رابط إعادة تعيين كلمة المرور. تحقّق من بريدك ومن مجلد الرسائل غير المرغوب فيها.',
  'auth.completingSignIn': 'جارٍ إكمال تسجيل الدخول',
  'auth.authFailed': 'فشل التحقق',
  'auth.authTimedOut': 'انتهت مهلة التحقق. يُرجى محاولة تسجيل الدخول مرة أخرى.',
  'auth.authFailedRetry': 'فشل التحقق. يُرجى المحاولة مرة أخرى.',
  'auth.redirectingToLogin': 'جارٍ التحويل إلى تسجيل الدخول…',
  'auth.forgotPasswordSub': 'سنرسل إليك رابطًا لإعادة تعيين كلمة المرور.',
  'auth.sendResetLink': 'إرسال رابط الإعادة',
  'auth.sending': 'جارٍ الإرسال…',
  'auth.resetLinkSentBody':
    'تحقّق من بريدك الإلكتروني للحصول على رابط إعادة تعيين كلمة المرور. تنتهي صلاحيته بعد ساعة.',
  'auth.backToSignIn': 'العودة إلى تسجيل الدخول',
  'auth.welcomeBack': 'مرحبًا بعودتك',
  'auth.signInSubtitle': 'سجّل الدخول لإدارة النطاقات التي تراقبها',
  'auth.kicker.secureAccess': 'دخول آمن',
  'auth.createAccount': 'إنشاء حساب',
  'auth.createYourAccount': 'أنشئ حسابك',
  'auth.signupSubtitle': 'ابدأ بمراقبة نطاقات عملائك',
  'auth.workEmail': 'بريد العمل الإلكتروني',
  'auth.workspaceName': 'اسم مساحة العمل',
  'auth.passwordHint': 'يجب أن تتكون من 8 أحرف على الأقل',
  'auth.forgotPassword': 'إعادة تعيين كلمة المرور',
  'auth.kicker.recovery': 'الاستعادة',
  'auth.linkSent': 'تم إرسال الرابط',
  'auth.authenticating': 'جارٍ التحقق',
  'auth.goToLogin': 'الانتقال إلى تسجيل الدخول',
  'auth.goToDashboard': 'الانتقال إلى لوحة التحكم',
  // Placeholders stay Latin — they are literal input examples.
  'auth.placeholder.email': 'you@company.com',
  'auth.placeholder.workspace': 'Acme Web Solutions',
  'auth.placeholder.contactEmail': 'hello@acme.com',

  // ── Invitations ─────────────────────────────────────────────────────
  'auth.invite.title': 'دعوة',
  'auth.invite.invalidLink': 'رابط الدعوة غير صالح',
  'auth.invite.invalid': 'رابط غير صالح',
  'auth.invite.accepting': 'جارٍ القبول',
  'auth.invite.accepted': 'تم القبول',
  'auth.invite.joining': 'جارٍ الانضمام إلى مساحة العمل',
  'auth.invite.welcome': 'مرحبًا بك في الفريق',
  'auth.invite.failed': 'فشلت الدعوة',

  // ── Settings ────────────────────────────────────────────────────────
  'settings.title': 'الإعدادات',
  'settings.kicker': 'مساحة العمل',
  'settings.profileInformation': 'معلومات الحساب',
  'settings.workspaceName': 'اسم مساحة العمل',
  'settings.adminEmail': 'بريد المسؤول الإلكتروني',
  'settings.adminEmailHelp':
    'مرتبط بحساب الدخول. لتغييره استخدم مزوّد المصادقة الخاص بك.',
  'settings.whatsappNumber': 'رقم تنبيهات WhatsApp',
  'settings.whatsappHelp':
    'الرقم الذي يستقبل تنبيهات الحوادث عبر WhatsApp. استخدم الصيغة الدولية.',
  'settings.placeholder.workspace': 'اسم مساحة العمل',
  'settings.placeholder.whatsapp': 'مثال: +966501234567',
  'settings.language.label': 'لغة العرض',
  'settings.language.help': 'تغيّر لغة الواجهة لحسابك فقط.',
  'settings.notificationLanguage.label': 'لغة الإشعارات',
  'settings.notificationLanguage.help':
    'لغة رسائل الحوادث عبر البريد وWhatsApp لمساحة العمل هذه. تبقى تقارير PDF بالإنجليزية.',
  'settings.saved': 'تم حفظ الإعدادات.',
  'settings.saveFailed': 'فشل حفظ الإعدادات.',
  'settings.subtitle': 'إدارة ملف مساحة العمل وإعدادات التنبيهات.',
  'settings.language.saved': 'تم تحديث اللغة.',
  'settings.language.failed': 'فشل تحديث اللغة.',
  // Language names appear in their own language, as is conventional in
  // language pickers — an Arabic reader looking for English scans for
  // "English", not "الإنجليزية".
  'settings.language.english': 'English',
  'settings.language.arabic': 'العربية',

  // ── Domains ─────────────────────────────────────────────────────────
  'domains.title': 'النطاقات',
  'domains.kicker': 'الأسطول',
  'domains.add': 'إضافة نطاق',
  'domains.delete': 'حذف النطاق',
  'domains.websiteUrl': 'رابط الموقع',
  'domains.group': 'المجموعة',
  'domains.noGroup': 'بدون مجموعة',
  'domains.lastChecked': 'آخر فحص',
  'domains.checkNow': 'افحص الآن',
  'domains.checkQueued': 'تمت إضافة الفحص إلى القائمة',
  'domains.backToDomains': 'العودة إلى النطاقات',
  'domains.overview': 'نظرة عامة',
  'domains.statusOverview': 'نظرة عامة على الحالة',
  // REVIEW: 'خط الأساس' is the literal calque for "baseline". Alternative:
  // 'النسخة المرجعية' (reference copy), which describes the stored snapshot
  // more concretely for a non-specialist.
  'domains.baseline': 'خط الأساس',
  'domains.sslCertificate': 'شهادة SSL',
  'domains.incidentHistory': 'سجل الحوادث',
  'domains.settings': 'إعدادات النطاق',
  'domains.placeholder.url': 'https://example.com',
  'domains.subtitle': 'إدارة المواقع التي تراقبها.',
  'domains.loadFailed': 'فشل تحميل النطاقات.',
  'domains.url': 'الرابط',
  'domains.groupOptional': 'المجموعة (اختياري)',
  'domains.addDialogDescription': 'أضف موقعًا لمراقبة التشويه والتوافر وشهادات SSL.',
  'domains.enrolled': 'تمت إضافة النطاق',
  'domains.deleted': 'تم حذف النطاق',
  'domains.deleteFailed': 'فشل حذف النطاق',
  'domains.never': 'لم يحدث',
  'domains.addFirst': 'أضف أول نطاق لك',
  'domains.emptyMessage': 'ابدأ بمراقبة موقعك الأول',
  'domains.unit.one': 'نطاق',
  'domains.unit.other': 'نطاقات',

  // ── Domain status ───────────────────────────────────────────────────
  'domains.status.online': 'متصل',
  'domains.status.offline': 'غير متصل',
  // REVIEW: defacement is the product's core concept and the hardest term.
  // 'مُشوَّه' = visually disfigured, the closest single-word rendering and
  // what security press uses. Alternatives: 'تم اختراقه' (was breached —
  // accurate but broader, implies more than page defacement), or
  // 'تم تشويه الصفحة' (the page was defaced — clearer, but too long for a
  // status badge). Same fork drives incidents.type.defacement below.
  'domains.status.defaced': 'مُشوَّه',
  'domains.status.paused': 'موقوف',
  'domains.status.pending': 'قيد الانتظار',
  'domains.status.sslWarning': 'تحذير SSL',
  'domains.status.all': 'جميع الحالات',
  'domains.status.filter': 'تصفية بالحالة',

  // ── Incidents ───────────────────────────────────────────────────────
  'incidents.title': 'سجل الحوادث',
  'incidents.kicker': 'الإشارات',
  'incidents.severity': 'الخطورة',
  'incidents.allSeverities': 'جميع مستويات الخطورة',
  'incidents.allTypes': 'جميع الأنواع',
  'incidents.subtitle': 'سجل شامل لجميع التنبيهات التلقائية عبر النطاقات المراقبة.',
  'incidents.loadFailed': 'فشل تحميل الحوادث.',
  'incidents.timestamp': 'التوقيت',
  'incidents.domain': 'النطاق',
  'incidents.details': 'التفاصيل',
  'incidents.showing': 'عرض',
  'incidents.emptyMessage': 'لا توجد حوادث مطابقة للفلاتر المحددة',
  'incidents.variance': 'نسبة التغيّر: {value}%',
  'incidents.statusCode': 'رمز الحالة: {code}',
  'incidents.timeout': 'انتهت المهلة',
  'incidents.unit.one': 'حادث',
  'incidents.unit.other': 'حوادث',
  // Placeholders keep Latin braces; only the connecting word is translated.
  'incidents.countOf': '{shown} من {total}',

  'incidents.severity.critical': 'حرج',
  'incidents.severity.high': 'مرتفع',
  'incidents.severity.medium': 'متوسط',
  'incidents.severity.low': 'منخفض',

  // REVIEW: see domains.status.defaced — keep both renderings consistent.
  'incidents.type.defacement': 'تشويه',
  'incidents.type.downtime': 'انقطاع',
  'incidents.type.sslExpiry': 'انتهاء شهادة SSL',
  'incidents.type.sslWarning': 'تحذير SSL',

  // ── Groups ──────────────────────────────────────────────────────────
  'groups.subtitle': 'نظّم النطاقات حسب العميل أو القسم أو البيئة. اختياري تمامًا.',
  'groups.loadFailed': 'فشل تحميل المجموعات.',
  'groups.emptyMessage': 'المجموعات اختيارية — أضف واحدة لتنظيم النطاقات حسب العميل أو القسم أو البيئة',
  'groups.addDialogDescription': 'سمِّ مجموعة لتنظيم النطاقات المرتبطة. بيانات التواصل اختيارية.',
  'groups.added': 'تمت إضافة المجموعة',
  'groups.deleted': 'تم حذف المجموعة',
  'groups.deleteFailed': 'فشل حذف المجموعة',
  'groups.title': 'المجموعات',
  'groups.add': 'إضافة مجموعة',
  'groups.delete': 'حذف المجموعة',
  'groups.name': 'اسم المجموعة',
  'groups.contactEmail': 'بريد التواصل الإلكتروني',
  'groups.save': 'حفظ المجموعة',
  'groups.placeholder.notes': 'ملاحظات داخلية عن هذه المجموعة…',

  // ── Team ────────────────────────────────────────────────────────────
  'team.title': 'الفريق',
  'team.kicker': 'المشغّلون',
  'team.invite': 'دعوة عضو إلى الفريق',
  'team.inviteLink': 'رابط الدعوة',
  'team.invitationCreated': 'تم إنشاء الدعوة',
  'team.expired': 'منتهية الصلاحية',
  'team.role': 'الدور',
  'team.placeholder.email': 'colleague@example.com',
  'team.member.one': 'عضو',
  'team.member.other': 'أعضاء',

  // ── Billing ─────────────────────────────────────────────────────────
  'billing.title': 'الفواتير والخطط',
  'billing.kicker': 'الفواتير',
  'billing.currentPlan': 'الخطة الحالية',
  'billing.invoiceHistory': 'سجل الفواتير',
  'billing.viewAllInvoices': 'عرض جميع الفواتير',
  'billing.whatChanges': 'ما الذي سيتغيّر',
  'billing.whatsappEnabled': 'تنبيهات WhatsApp مُفعّلة',
  'billing.whatsappDisabled': 'سيتم تعطيل تنبيهات WhatsApp',
  'billing.pdfEnabled': 'التقارير الأسبوعية بصيغة PDF مُفعّلة',
  'billing.pdfDisabled': 'سيتم تعطيل التقارير الأسبوعية بصيغة PDF',

  // Plan names are product SKUs — left Latin so they match the invoice,
  // the pricing page, and anything support says on a call.
  'billing.plan.starter': 'Starter',
  'billing.plan.professional': 'Professional',
  'billing.plan.enterprise': 'Enterprise',
  'billing.status.active': 'نشطة',
  'billing.status.trialing': 'فترة تجريبية',
  'billing.status.pastDue': 'متأخرة السداد',
  'billing.status.canceled': 'ملغاة',

  // ── Invoices ────────────────────────────────────────────────────────
  'invoices.title': 'سجل الفواتير',
  'invoices.kicker': 'الفواتير',

  // ── Dashboard ───────────────────────────────────────────────────────
  'dashboard.title': 'لوحة التحكم',
  'dashboard.kicker': 'نظرة عامة',
  'dashboard.incidentActivity': 'نشاط الحوادث',
  'dashboard.recentAlerts': 'أحدث التنبيهات',
  'dashboard.domainStatusMap': 'خريطة حالة النطاقات',
  'dashboard.chartPeriod': 'الفترة الزمنية للمخطط',

  // ── Admin ───────────────────────────────────────────────────────────
  'admin.overview': 'نظرة عامة للإدارة',
  'admin.allDomains': 'جميع النطاقات',
  'admin.allIncidents': 'جميع الحوادث',
  'admin.allWorkspaces': 'جميع مساحات العمل',
  'admin.domainStatus': 'حالة النطاقات',
  'admin.planDistribution': 'توزيع الخطط',

  // ── Empty states ────────────────────────────────────────────────────
  'empty.domains': 'لا توجد نطاقات مراقبة بعد',
  'empty.incidents': 'لا توجد حوادث',
  'empty.groups': 'لا توجد مجموعات بعد',
  'empty.invoices': 'لا توجد فواتير بعد',
  'empty.team': 'لا يوجد أعضاء في الفريق بعد',

  // ── Batch 3 (team, invoices, invitations) ──────────────────────────
  'team.subtitle': 'إدارة أعضاء مساحة العمل والدعوات.',
  'team.inviteDialogDescription': 'أرسل رابط دعوة لإضافة شخص إلى مساحة العمل.',
  'team.inviteMember': 'دعوة عضو',
  'team.createInvite': 'إنشاء دعوة',
  'team.creating': 'جارٍ الإنشاء…',
  'team.createFailed': 'فشل إنشاء الدعوة.',
  'team.loadFailed': 'فشل تحميل الدعوات.',
  'team.revoke': 'إلغاء',
  'team.revoking': 'جارٍ الإلغاء…',
  'team.revoked': 'تم إلغاء الدعوة',
  'team.revokeFailed': 'فشل إلغاء الدعوة.',
  'team.copy': 'نسخ',
  'team.copied': 'تم النسخ',
  'team.yourMembership': 'عضويتك',
  'team.pendingInvitations': 'الدعوات المعلّقة',
  'team.noPendingInvitations': 'لا توجد دعوات معلّقة',
  'team.invitePrompt': 'ادعُ أعضاء الفريق للتعاون في مساحة العمل.',
  'team.expiredInvitations': 'الدعوات المنتهية',
  'team.ownersOnly': 'يمكن لمالكي مساحة العمل والمسؤولين فقط إدارة دعوات الفريق.',
  'team.role.owner': 'مالك',
  'team.role.admin': 'مسؤول',
  'team.role.member': 'عضو',
  'invoices.subtitle': 'اعرض فواتيرك السابقة ونزّلها.',
  'invoices.loadFailed': 'فشل تحميل الفواتير.',
  'invoices.date': 'التاريخ',
  'invoices.invoice': 'الفاتورة',
  'invoices.description': 'الوصف',
  'invoices.amount': 'المبلغ',
  'invoices.receipt': 'الإيصال',
  'invoices.backToBilling': 'العودة إلى الفواتير',
  'invoices.emptyMessage': 'ستظهر الفواتير هنا بعد أول عملية دفع',
  'invoices.page': 'صفحة {n}',
  'invoices.status.paid': 'مدفوعة',
  'invoices.status.pending': 'قيد الانتظار',
  'invoices.status.void': 'ملغاة',
  'invoices.status.failed': 'فاشلة',
  'invoices.status.unknown': 'غير معروف',
  'auth.invite.joined': 'لقد انضممت إلى مساحة العمل.',
  'auth.invite.acceptFailed': 'فشل قبول الدعوة.',
  'auth.invite.invited': 'لقد تلقّيت دعوة',
  'auth.invite.signInToAccept': 'سجّل الدخول للقبول',
  'auth.invite.createAnAccount': 'إنشاء حساب',
  'auth.invite.useInvitedEmail': 'استخدم البريد الإلكتروني الذي أُرسلت إليه الدعوة',
  'auth.invite.tryAgain': 'حاول مرة أخرى',

  // ── Batch 4 (domain detail, billing) ───────────────────────────────
  'domains.notFound': 'النطاق غير موجود',
  'domains.visitSite': 'زيارة الموقع',
  'domains.kickerDetail': 'النطاق',
  'domains.groupLabel': 'المجموعة: {name}',
  'domains.active': 'نشط',
  'domains.paused': 'موقوف',
  'domains.uptimeHistory': 'سجل التوافر لـ 30 يومًا',
  'domains.uptimeAvg': '{value}% متوسط',
  'domains.uptimePercent': '{value}% توافر',
  'domains.noUptimeData': 'لا توجد بيانات توافر بعد',
  'domains.currentStatus': 'الحالة الحالية',
  'domains.statusUnknown': 'غير معروف',
  'domains.checkInterval': 'فترة الفحص',
  'domains.minutesShort': '{n} دقيقة',
  'domains.minutesLong': '{n} دقيقة',
  'domains.consecutiveFailures': 'حالات الفشل المتتالية',
  'domains.expiresOn': 'تنتهي في',
  'domains.daysRemaining': 'الأيام المتبقية',
  'domains.noSslData': 'لا توجد بيانات SSL بعد',
  'domains.hash': 'البصمة',
  'domains.captured': 'تم الالتقاط',
  'domains.resetBaseline': 'إعادة تعيين خط الأساس',
  'domains.resetting': 'جارٍ إعادة التعيين…',
  'domains.baselineReset': 'تم إعادة تعيين خط الأساس',
  'domains.baselineResetBody': 'تم التقاط مرجع جديد.',
  'domains.resetBaselineFailed': 'فشل إعادة تعيين خط الأساس.',
  'domains.baselineOwnersOnly': 'يمكن للمالكين والمسؤولين فقط إعادة تعيين خطوط الأساس',
  'domains.noIncidentsRecorded': 'لم تُسجَّل أي حوادث بعد',
  'domains.monitoring': 'المراقبة',
  'domains.settingsApiNote': 'يُدار تعديل فترة الفحص والتفعيل عبر الـ API؛ تواصل مع مسؤول مساحة العمل لتغيير وتيرة المراقبة.',
  'domains.checkEnqueued': 'تمت إضافة الفحص إلى القائمة',
  'domains.manualCheckQueued': 'تمت إضافة فحص يدوي إلى القائمة.',
  'incidents.withCount': 'الحوادث ({n})',
  'billing.subtitle': 'إدارة اشتراكك ومقارنة الخطط وعرض سجل المدفوعات.',
  'billing.loadFailed': 'فشل تحميل معلومات الفواتير.',
  'billing.status.trial': 'تجريبية',
  'billing.downgradeScheduled': 'تمت جدولة التخفيض',
  'billing.canceled': 'تم إلغاء الاشتراك',
  'billing.canceledBody': 'يستمر الوصول حتى نهاية الفترة.',
  'billing.cancelFailed': 'فشل إلغاء الاشتراك.',
  'billing.reactivated': 'تم تفعيل الاشتراك مرة أخرى',
  'billing.reactivateFailed': 'فشل تفعيل الاشتراك.',
  'billing.upgradeTo': 'الترقية إلى {plan}',
  'billing.downgradeTo': 'التخفيض إلى {plan}',
  'billing.emptyInvoicesMessage': 'تظهر الفواتير بعد أول عملية دفع',

  // ── Batch 4b (billing plans and dialogs) ───────────────────────────
  'billing.feature.domainsUpTo': 'حتى {n} نطاقًا مراقبًا',
  'billing.feature.interval5': 'فحص كل 5 دقائق',
  'billing.feature.interval1': 'فحص كل دقيقة',
  'billing.feature.interval30s': 'فحص كل 30 ثانية',
  'billing.feature.detection': 'كشف التوافر والتشويه',
  'billing.feature.ssl': 'مراقبة شهادات SSL',
  'billing.feature.whatsapp': 'تنبيهات WhatsApp',
  'billing.feature.pdf': 'تقارير أسبوعية بصيغة PDF',
  'billing.feature.support': 'دعم ذو أولوية',
  'billing.perMonth': '/شهر',
  'billing.cancelsOn': 'يُلغى في',
  'billing.renewsOn': 'يُجدَّد في',
  'billing.downgradeScheduledTo': 'تم جدولة التخفيض إلى {plan}',
  'billing.working': 'جارٍ التنفيذ…',
  'billing.reactivateSubscription': 'إعادة تفعيل الاشتراك',
  'billing.cancelSubscription': 'إلغاء الاشتراك',
  'billing.upgradeDialogDescription': 'ستُحوَّل إلى مزوّد الدفع الآمن لإتمام الترقية.',
  'billing.downgradeDialogDescription': 'سيتم تخفيض خطتك في نهاية فترة الفوترة الحالية{suffix}.',
  'billing.domainLimitReduces': 'يقل حد النطاقات إلى {n}',
  'billing.keepFeaturesNote': 'ستحتفظ بميزات خطتك الحالية حتى نهاية الفترة. لا توجد مبالغ مُستردة للفترات الجزئية.',
};
