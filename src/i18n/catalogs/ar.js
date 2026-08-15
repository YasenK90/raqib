'use strict';

// Arabic counterpart to en.js. Same flat keys, same {placeholders} — the
// catalog parity test fails the build if either drifts.
//
// Arabic here is a convenience locale: the audience is MENA operators who read
// Arabic by preference but work in an English-labelled industry. Technical
// tokens that appear in the product UI, in logs, and in vendor dashboards —
// SSL, URL, HTTP status codes — stay Latin rather than being transliterated,
// because a translated token is harder to match against what the operator sees
// everywhere else.
module.exports = {
    // ── Generic ─────────────────────────────────────────────────────────
    'errors.generic.internal': 'حدث خطأ ما. يرجى المحاولة مرة أخرى.',
    'errors.generic.badRequest': 'طلب غير صالح',
    'errors.generic.unauthorized': 'غير مصرح',
    'errors.generic.forbidden': 'ممنوع',
    'errors.generic.notFound': 'غير موجود',
    'errors.generic.conflict': 'تعارض',
    'errors.generic.tooManyRequests': 'طلبات كثيرة جدًا',
    'errors.generic.notFoundRoute': 'المسار المطلوب غير موجود.',
    'errors.generic.rateLimited': 'طلبات كثيرة جدًا. يرجى المحاولة بعد {seconds} ثانية.',

    // ── Auth ────────────────────────────────────────────────────────────
    'errors.auth.credentialsRequired': 'البريد الإلكتروني وكلمة المرور واسم مساحة العمل مطلوبة.',
    'errors.auth.passwordTooShort': 'يجب أن تكون كلمة المرور 8 أحرف على الأقل.',
    'errors.auth.emailTaken': 'يوجد حساب مسجل بهذا البريد الإلكتروني بالفعل.',
    'errors.auth.signupFailed': 'تعذر إنشاء الحساب. يرجى المحاولة مرة أخرى.',
    'errors.auth.loginRequired': 'البريد الإلكتروني وكلمة المرور مطلوبان.',
    'errors.auth.invalidCredentials': 'البريد الإلكتروني أو كلمة المرور غير صحيحة.',
    'errors.auth.loginFailed': 'تعذر تسجيل الدخول. يرجى المحاولة مرة أخرى.',
    'errors.auth.emailRequired': 'البريد الإلكتروني مطلوب.',
    'errors.auth.resetFailed': 'تعذر إرسال رابط إعادة التعيين. يرجى المحاولة مرة أخرى.',
    'errors.auth.refreshTokenRequired': 'رمز التحديث مطلوب.',
    'errors.auth.refreshFailed': 'انتهت الجلسة. يرجى تسجيل الدخول مرة أخرى.',
    'errors.auth.profileFetchFailed': 'تعذر جلب الملف الشخصي.',
    'errors.auth.workspacesFetchFailed': 'تعذر جلب مساحات العمل.',
    'errors.auth.noFieldsToUpdate': 'لا توجد حقول صالحة للتحديث.',
    'errors.auth.unsupportedLocale': 'لغة غير مدعومة.',
    'errors.auth.workspaceUpdateFailed': 'تعذر تحديث مساحة العمل.',
    'errors.auth.profileUpdateFailed': 'تعذر تحديث الملف الشخصي.',
    'errors.auth.missingToken': 'تسجيل الدخول مطلوب.',
    'errors.auth.invalidToken': 'الجلسة غير صالحة أو منتهية.',
    'errors.auth.workspaceHeaderRequired': 'ترويسة X-Workspace-Id مطلوبة.',
    'errors.auth.notAMember': 'ليس لديك صلاحية الوصول إلى مساحة العمل هذه.',
    'errors.auth.insufficientRole': 'هذا الإجراء يتطلب صلاحية أعلى.',
    'errors.auth.adminOnly': 'مطلوب صلاحية مدير المنصة.',

    // ── Workspaces / groups ─────────────────────────────────────────────
    'errors.groups.fetchFailed': 'تعذر جلب المجموعات.',
    'errors.groups.notFound': 'المجموعة غير موجودة.',
    'errors.groups.nameRequired': 'الاسم مطلوب.',
    'errors.groups.createFailed': 'تعذر إنشاء المجموعة.',
    'errors.groups.updateFailed': 'تعذر تحديث المجموعة.',
    'errors.groups.deleteFailed': 'تعذر حذف المجموعة.',
    'errors.groups.noFieldsToUpdate': 'لا توجد حقول صالحة للتحديث.',

    // ── Domains ─────────────────────────────────────────────────────────
    'errors.domains.fetchFailed': 'تعذر جلب النطاقات.',
    'errors.domains.notFound': 'النطاق غير موجود.',
    'errors.domains.urlRequired': 'حقل URL مطلوب.',
    'errors.domains.invalidUrl': 'لا يبدو هذا عنوان URL صالحًا.',
    'errors.domains.limitReached': 'تم الوصول إلى حد النطاقات ({limit}). يرجى ترقية خطتك.',
    'errors.domains.alreadyExists': 'هذا النطاق مراقب بالفعل.',
    'errors.domains.createFailed': 'تعذر إضافة النطاق.',
    'errors.domains.updateFailed': 'تعذر تحديث النطاق.',
    'errors.domains.deleteFailed': 'تعذر حذف النطاق.',
    'errors.domains.intervalTooShort': 'أقل فترة تحقق في خطتك هي {min} ثانية.',
    'errors.domains.checkFailed': 'تعذر جدولة عملية التحقق.',
    'errors.domains.uptimeFailed': 'تعذر جلب سجل التوافر.',
    'errors.domains.blockedTarget': 'لا يمكن مراقبة هذا العنوان.',
    'errors.domains.noFieldsToUpdate': 'لا توجد حقول صالحة للتحديث.',

    // ── Baselines ───────────────────────────────────────────────────────
    'errors.baselines.notFound': 'لم تُسجَّل صورة مرجعية بعد.',
    'errors.baselines.fetchFailed': 'تعذر جلب الصورة المرجعية.',
    'errors.baselines.resetFailed': 'تعذر إعادة تعيين الصورة المرجعية.',
    'errors.baselines.captureFailed': 'تعذر التقاط صورة لهذه الصفحة.',

    // ── Incidents / notifications ───────────────────────────────────────
    'errors.incidents.fetchFailed': 'تعذر جلب الحوادث.',
    'errors.incidents.statsFailed': 'تعذر جلب الإحصائيات.',
    'errors.incidents.invalidId': 'معرّف الحادث غير صالح.',
    'errors.incidents.notFound': 'لم يتم العثور على الحادث.',
    'errors.incidents.alreadyResolved': 'تم حل هذا الحادث بالفعل.',
    'errors.incidents.invalidResolution': 'يجب أن تكون طريقة الحل إما "accepted" أو "false_positive".',
    'errors.incidents.notManuallyResolvable': 'حوادث التشويه فقط تُحل يدويًا — أما البقية فتُغلق تلقائيًا عند انتهاء المشكلة.',
    'errors.incidents.acknowledgeFailed': 'تعذر الإقرار بالحادث.',
    'errors.incidents.resolveFailed': 'تعذر حل الحادث.',
    'errors.maintenance.fetchFailed': 'تعذر تحميل فترات الصيانة.',
    'errors.maintenance.createFailed': 'تعذر إنشاء فترة الصيانة.',
    'errors.maintenance.updateFailed': 'تعذر تحديث فترة الصيانة.',
    'errors.maintenance.deleteFailed': 'تعذر حذف فترة الصيانة.',
    'errors.maintenance.notFound': 'لم يتم العثور على فترة الصيانة.',
    'errors.maintenance.invalidId': 'معرّف فترة الصيانة غير صالح.',
    'errors.maintenance.noFields': 'لا توجد حقول للتحديث.',
    'errors.alerts.invalidPrefs': 'إعدادات التنبيهات غير صالحة.',
    'errors.notifications.fetchFailed': 'تعذر جلب التنبيهات.',
    'errors.notifications.markReadFailed': 'تعذر تعليم التنبيهات كمقروءة.',

    // ── Invitations ─────────────────────────────────────────────────────
    'errors.invites.emailRequired': 'البريد الإلكتروني مطلوب.',
    'errors.invites.invalidRole': 'يجب أن تكون الصلاحية إحدى: admin أو member.',
    'errors.invites.adminCanOnlyInviteMembers': 'يمكن للمدراء دعوة الأعضاء فقط.',
    'errors.invites.alreadyMember': 'هذا الشخص عضو في مساحة العمل بالفعل.',
    'errors.invites.alreadyInvited': 'هناك دعوة معلقة لهذا العنوان بالفعل.',
    'errors.invites.createFailed': 'تعذر إنشاء الدعوة.',
    'errors.invites.fetchFailed': 'تعذر جلب الدعوات.',
    'errors.invites.notFound': 'الدعوة غير موجودة.',
    'errors.invites.revokeFailed': 'تعذر إلغاء الدعوة.',
    'errors.invites.tokenRequired': 'الرمز مطلوب.',
    'errors.invites.invalidToken': 'رابط الدعوة غير صالح.',
    'errors.invites.expired': 'انتهت صلاحية هذه الدعوة.',
    'errors.invites.emailMismatch': 'أُرسلت هذه الدعوة إلى بريد إلكتروني مختلف.',
    'errors.invites.acceptFailed': 'تعذر قبول الدعوة.',

    // ── Billing ─────────────────────────────────────────────────────────
    'errors.billing.stateFailed': 'تعذر جلب تفاصيل الفوترة.',
    'errors.billing.planRequired': 'حقل الخطة مطلوب.',
    'errors.billing.invalidPlan': 'خطة غير معروفة.',
    'errors.billing.alreadyOnPlan': 'أنت مشترك في هذه الخطة بالفعل.',
    'errors.billing.checkoutFailed': 'تعذر بدء عملية الدفع. يرجى المحاولة مرة أخرى.',
    'errors.billing.noPaymentMethod': 'لا توجد وسيلة دفع محفوظة.',
    'errors.billing.cancelFailed': 'تعذر إلغاء الاشتراك.',
    'errors.billing.reactivateFailed': 'تعذر إعادة تنشيط الاشتراك.',
    'errors.billing.notCancelled': 'هذا الاشتراك غير مجدول للإلغاء.',
    'errors.billing.invoicesFailed': 'تعذر جلب الفواتير.',
    'errors.billing.webhookFailed': 'تعذر معالجة إشعار الدفع.',

    // ── Admin ───────────────────────────────────────────────────────────
    'errors.admin.statsFailed': 'تعذر جلب إحصائيات المنصة.',
    'errors.admin.workspacesFailed': 'تعذر جلب مساحات العمل.',
    'errors.admin.workspaceNotFound': 'مساحة العمل غير موجودة.',
    'errors.admin.workspaceUpdateFailed': 'تعذر تحديث مساحة العمل.',
    'errors.admin.domainsFailed': 'تعذر جلب النطاقات.',
    'errors.admin.incidentsFailed': 'تعذر جلب الحوادث.',
    'errors.admin.noFieldsToUpdate': 'لا توجد حقول صالحة للتحديث.',
    'errors.admin.workspaceFetchFailed': 'تعذر جلب مساحة العمل.',

    // ── Additional auth cases ───────────────────────────────────────────
    'errors.auth.serviceUnavailable': 'خدمة المصادقة غير متاحة. يرجى المحاولة مرة أخرى.',
    'errors.auth.invalidWorkspaceId': 'معرّف مساحة العمل غير صالح.',
    'errors.auth.profileNotFound': 'الملف الشخصي غير موجود.',
    'errors.auth.workspaceValidationFailed': 'تعذر التحقق من صلاحية الوصول إلى مساحة العمل.',
    'errors.auth.cannotUpdateWorkspace': 'ليست لديك صلاحية تحديث مساحة العمل هذه.',
    'errors.auth.noRefreshToken': 'لا يوجد رمز تحديث متاح. يرجى تسجيل الدخول مرة أخرى.',
    'errors.auth.tokenExpired': 'هذا الرابط غير صالح أو انتهت صلاحيته.',
    'errors.auth.malformedAuthHeader': 'ترويسة Authorization مفقودة أو غير صالحة.',

    // ── Additional domain cases ─────────────────────────────────────────
    'errors.domains.fetchOneFailed': 'تعذر جلب النطاق.',
    'errors.domains.schemeNotAllowed': 'المسموح به هو عناوين HTTP و HTTPS فقط.',
    'errors.domains.paused': 'هذا النطاق موقوف مؤقتًا. يرجى تنشيطه قبل إجراء التحقق.',
    'errors.domains.serviceUnavailable': 'الخدمة غير متاحة مؤقتًا. يرجى المحاولة بعد قليل.',
    'errors.domains.queueBusy': 'النظام مشغول بمعالجة عمليات التحقق. يرجى المحاولة بعد قليل.',
    'errors.domains.subscriptionInactive': 'اشتراكك غير نشط. يرجى تحديث بيانات الفوترة لإضافة نطاقات.',
    'errors.domains.invalidInterval': 'يجب أن تكون فترة التحقق عددًا صحيحًا من الثواني بين 30 و 86400.',

    // ── Additional billing cases ────────────────────────────────────────
    'errors.billing.cancellationPending': 'هناك طلب إلغاء معلق بالفعل.',
    'errors.billing.onlyActiveCancellable': 'يمكن إلغاء الاشتراكات النشطة فقط.',
    'errors.billing.invalidTargetTier': 'الخطة المستهدفة غير صالحة.',

    // ── Additional invitation cases ─────────────────────────────────────
    'errors.invites.ownerOnlyInvitesAdmins': 'يمكن للمالكين فقط دعوة المدراء.',
    'errors.invites.invalidInviteId': 'معرّف الدعوة غير صالح.',
    'errors.invites.selfAlreadyMember': 'أنت عضو في مساحة العمل هذه بالفعل.',

    // ── Additional group cases ──────────────────────────────────────────
    'errors.groups.fetchOneFailed': 'تعذر جلب المجموعة.',
    'errors.groups.nameTooLong': 'اسم المجموعة مطلوب ويجب ألا يتجاوز 255 حرفًا.',
    'errors.groups.emailTooLong': 'يجب ألا يتجاوز البريد الإلكتروني 255 حرفًا.',
    'errors.groups.phoneTooLong': 'يجب ألا يتجاوز رقم الهاتف 30 حرفًا.',
    'errors.groups.notesTooLong': 'يجب ألا تتجاوز الملاحظات 5000 حرف.',

    // ── Success confirmations ───────────────────────────────────────────
    'messages.auth.loggedOut': 'تم تسجيل الخروج.',
    'messages.auth.resetLinkSent': 'إذا كان هناك حساب مسجل بهذا البريد الإلكتروني، فسيصل رابط إعادة تعيين كلمة المرور قريبًا.',
    'messages.domains.removed': 'تم حذف النطاق.',
    'messages.domains.checkEnqueued': 'تم جدولة التحقق. ستظهر النتائج في قائمة الحوادث قريبًا.',
    'messages.groups.removed': 'تم حذف المجموعة.',
    'messages.invites.revoked': 'تم إلغاء الدعوة.',
    'messages.billing.cancelScheduled': 'سيُلغى اشتراكك في نهاية فترة الفوترة الحالية.',
    'messages.billing.reactivated': 'سيستمر اشتراكك كالمعتاد.',
    'messages.billing.downgradeScheduled': 'سيسري التغيير إلى خطة {plan} في نهاية فترة الفوترة الحالية.',
    'messages.invites.joined': 'لقد انضممت إلى {workspace} بصفة {role}.',
    'messages.invites.workspaceFallback': 'مساحة العمل',

    // ── Alerts ──────────────────────────────────────────────────────────
    'alerts.type.downtime': 'توقف',
    'alerts.type.defacement': 'تشويه',
    'alerts.type.sslExpiry': 'انتهت شهادة SSL',
    'alerts.type.sslWarning': 'تحذير شهادة SSL',

    'alerts.severity.critical': 'حرج',
    'alerts.severity.high': 'مرتفع',
    'alerts.severity.medium': 'متوسط',
    'alerts.severity.low': 'منخفض',

    'alerts.email.subject': '[{severity}] {type} — {domain}',
    'alerts.email.heading': 'تم رصد حادث',
    'alerts.email.intro': 'رصد تحقق تلقائي مشكلة في أحد النطاقات التي تراقبها.',
    'alerts.email.label.domain': 'النطاق',
    'alerts.email.label.type': 'النوع',
    'alerts.email.label.severity': 'الخطورة',
    'alerts.email.label.details': 'التفاصيل',
    'alerts.email.label.detectedAt': 'وقت الرصد',
    'alerts.email.label.screenshot': 'لقطة الشاشة',
    'alerts.email.screenshotAlt': 'لقطة شاشة للحادث',
    'alerts.email.cta': 'العرض في لوحة التحكم',
    'alerts.email.footer': 'Sentinel — تنبيه مراقبة تلقائي لـ {workspace}. يرجى عدم الرد على هذه الرسالة.',
    'alerts.email.resolved.badge': 'تم الحل',
    'alerts.email.resolved.subject': 'تم الحل: {type} — {domain}',
    'alerts.email.resolved.heading': 'تم حل الحادث',
    'alerts.email.resolved.intro': 'انتهت مشكلة {type} على هذا النطاق. لا يلزم أي إجراء.',
    'alerts.email.resolved.label.resolvedAt': 'وقت الحل',
    'alerts.email.resolved.cta': 'عرض السجل',
    'alerts.detail.variance': 'نسبة التغيير المرئي: {value}%',
    'alerts.detail.statusCode': 'رمز الحالة: {code}',
    'alerts.detail.timeout': 'انتهت المدة',

    'alerts.whatsapp.title': 'تنبيه تشويه',
    'alerts.whatsapp.domain': 'النطاق',
    'alerts.whatsapp.variance': 'نسبة التغيير',
    'alerts.whatsapp.workspace': 'مساحة العمل',
    'alerts.whatsapp.time': 'الوقت',
    'alerts.whatsapp.action': 'مطلوب تحقق فوري. تغيّرت البصمة المرئية لهذا الموقع بما يتجاوز الحد الآمن.',
};
