// English UI catalog.
//
// Flat dot-keyed strings, mirroring the backend catalog shape in
// src/i18n/catalogs/en.js so the mental model is identical on both sides.
//
// SCOPE: full app UI (spec 2026-08-09-i18n-frontend-rtl-design.md).
// The landing page stays English — Arabic is a convenience locale, not a
// co-primary one, so marketing copy is deliberately out of scope.
//
// Namespaces: nav common auth settings domains incidents groups team
// billing invoices admin empty errors.
//
// `common.*` holds anything used on more than one page. When in doubt put it
// there: a duplicated string is worse than an over-general namespace, because
// the two copies drift.
export default {
  // ── Navigation ──────────────────────────────────────────────────────
  'nav.dashboard': 'Dashboard',
  'nav.domains': 'Domains',
  'nav.incidents': 'Incidents',
  'nav.groups': 'Groups',
  'nav.team': 'Team',
  'nav.billing': 'Billing',
  'nav.settings': 'Settings',
  'nav.section.monitor': 'Monitor',
  'nav.section.admin': 'Admin',
  'nav.openMenu': 'Open menu',
  'nav.signOut': 'Sign out',

  // ── Shared vocabulary ───────────────────────────────────────────────
  'common.save': 'Save',
  'common.saveChanges': 'Save changes',
  'common.cancel': 'Cancel',
  'common.delete': 'Delete',
  'common.edit': 'Edit',
  'common.view': 'View',
  'common.done': 'Done',
  'common.close': 'Close',
  'common.search': 'Search',
  'common.loading': 'Loading',
  'common.error': 'Error',
  'common.success': 'Success',
  'common.failed': 'Failed',
  'common.status': 'Status',
  'common.type': 'Type',
  'common.plan': 'Plan',
  'common.actions': 'Actions',
  'common.optional': 'Optional',
  'common.yes': 'Yes',
  'common.no': 'No',
  'common.email': 'Email address',
  'common.password': 'Password',
  'common.phone': 'Phone',
  'common.notes': 'Notes',
  'common.saved': 'Saved',
  'common.saving': 'Saving…',
  'common.language': 'Language',
  'common.previousPage': 'Previous page',
  'common.nextPage': 'Next page',
  'common.fetchFailed': 'Fetch failed',

  // ── Auth ────────────────────────────────────────────────────────────
  'auth.signIn': 'Sign in',
  'auth.signingIn': 'Signing in…',
  'auth.signUp': 'Sign up',
  'auth.signingUp': 'Creating account…',
  'auth.forgotPasswordLink': 'Forgot password?',
  'auth.continueWithGoogle': 'Continue with Google',
  'auth.or': 'or',
  'auth.noAccount': "Don't have an account?",
  'auth.haveAccount': 'Already have an account?',
  'auth.signInFailed': 'Failed to sign in',
  'auth.googleFailed': 'Failed to sign in with Google',
  'auth.signupFailed': 'Failed to create account',
  'auth.passwordResetDone':
    'Your password has been reset. You can sign in with your new password.',
  'auth.hero.headlineA': 'Every site you run,',
  'auth.hero.headlineB': 'under constant watch.',
  'auth.hero.sub':
    "Real-time defacement detection, uptime monitoring, and SSL tracking — for one site or a thousand, whether they're yours, your clients', or your institution's.",
  'auth.kicker.enlist': 'Enlist',
  'auth.signupHero.headlineA': 'Launch your',
  'auth.signupHero.headlineB': 'monitoring operation.',
  'auth.signupHero.sub':
    'Most defacements are discovered days after they happen. Be the one who catches them in minutes, not days.',
  'auth.passwordTooShort': 'Password must be at least 8 characters long.',
  'auth.sendResetFailed': 'Failed to send reset link',
  'auth.resetSentTo':
    'If an account exists for {email}, you will receive a password reset link. Check your inbox and spam folder.',
  'auth.completingSignIn': 'Completing sign in',
  'auth.authFailed': 'Authentication failed',
  'auth.authTimedOut': 'Authentication timed out. Please try signing in again.',
  'auth.authFailedRetry': 'Authentication failed. Please try again.',
  'auth.redirectingToLogin': 'Redirecting to login…',
  'auth.forgotPasswordSub': "We'll email you a link to reset your password.",
  'auth.sendResetLink': 'Send reset link',
  'auth.sending': 'Sending…',
  'auth.resetLinkSentBody':
    'Check your inbox for a password reset link. It expires in one hour.',
  'auth.backToSignIn': 'Back to sign in',
  'auth.welcomeBack': 'Welcome back',
  'auth.signInSubtitle': 'Sign in to manage your monitored domains',
  'auth.kicker.secureAccess': 'Secure access',
  'auth.createAccount': 'Create account',
  'auth.createYourAccount': 'Create your account',
  'auth.signupSubtitle': 'Start monitoring domains for your clients',
  'auth.workEmail': 'Work email',
  'auth.workspaceName': 'Workspace name',
  'auth.passwordHint': 'Must be at least 8 characters',
  'auth.forgotPassword': 'Reset your password',
  'auth.kicker.recovery': 'Recovery',
  'auth.linkSent': 'Link sent',
  'auth.authenticating': 'Authenticating',
  'auth.goToLogin': 'Go to login',
  'auth.goToDashboard': 'Go to dashboard',
  'auth.placeholder.email': 'you@company.com',
  'auth.placeholder.workspace': 'Acme Web Solutions',
  'auth.placeholder.contactEmail': 'hello@acme.com',

  // ── Invitations ─────────────────────────────────────────────────────
  'auth.invite.title': 'Invitation',
  'auth.invite.invalidLink': 'Invalid invite link',
  'auth.invite.invalid': 'Invalid link',
  'auth.invite.accepting': 'Accepting',
  'auth.invite.accepted': 'Accepted',
  'auth.invite.joining': 'Joining workspace',
  'auth.invite.welcome': 'Welcome to the team',
  'auth.invite.failed': 'Invitation failed',

  // ── Settings ────────────────────────────────────────────────────────
  'settings.title': 'Settings',
  'settings.kicker': 'Workspace',
  'settings.profileInformation': 'Profile information',
  'settings.workspaceName': 'Workspace name',
  'settings.adminEmail': 'Admin email',
  'settings.adminEmailHelp':
    'Bound to your login. Change email via your auth provider if needed.',
  'settings.whatsappNumber': 'WhatsApp alert number',
  'settings.whatsappHelp':
    'Number to receive incident alerts via WhatsApp. Use international format.',
  'settings.placeholder.workspace': 'Your workspace name',
  'settings.placeholder.whatsapp': 'e.g. +966501234567',
  'settings.language.label': 'Display language',
  'settings.language.help': 'Changes the interface language for your account only.',
  'settings.notificationLanguage.label': 'Notification language',
  'settings.notificationLanguage.help':
    'Language for incident emails and WhatsApp alerts sent to this workspace. PDF reports remain in English.',
  'settings.saved': 'Settings saved.',
  'settings.saveFailed': 'Failed to save settings.',
  'settings.subtitle': 'Manage your workspace profile and alert configurations.',
  'settings.language.saved': 'Language updated.',
  'settings.language.failed': 'Failed to update language.',
  'settings.language.english': 'English',
  'settings.language.arabic': 'Arabic',

  // ── Domains ─────────────────────────────────────────────────────────
  'domains.title': 'Domains',
  'domains.kicker': 'Fleet',
  'domains.add': 'Add domain',
  'domains.delete': 'Delete domain',
  'domains.websiteUrl': 'Website URL',
  'domains.group': 'Group',
  'domains.noGroup': 'No group',
  'domains.lastChecked': 'Last checked',
  'domains.checkNow': 'Check now',
  'domains.checkQueued': 'Check queued',
  'domains.backToDomains': 'Back to domains',
  'domains.overview': 'Overview',
  'domains.statusOverview': 'Status overview',
  'domains.baseline': 'Baseline',
  'domains.sslCertificate': 'SSL certificate',
  'domains.incidentHistory': 'Incident history',
  'domains.settings': 'Domain settings',
  'domains.placeholder.url': 'https://example.com',
  'domains.unit.one': 'domain',
  'domains.unit.other': 'domains',

  // ── Domain status ───────────────────────────────────────────────────
  'domains.status.online': 'Online',
  'domains.status.offline': 'Offline',
  'domains.status.defaced': 'Defaced',
  'domains.status.paused': 'Paused',
  'domains.status.pending': 'Pending',
  'domains.status.sslWarning': 'SSL warning',
  'domains.status.all': 'All statuses',
  'domains.status.filter': 'Status filter',

  // ── Incidents ───────────────────────────────────────────────────────
  'incidents.title': 'Incident log',
  'incidents.kicker': 'Signals',
  'incidents.severity': 'Severity',
  'incidents.allSeverities': 'All severities',
  'incidents.allTypes': 'All types',
  'incidents.unit.one': 'incident',
  'incidents.unit.other': 'incidents',
  'incidents.countOf': '{shown} of {total}',

  'incidents.severity.critical': 'Critical',
  'incidents.severity.high': 'High',
  'incidents.severity.medium': 'Medium',
  'incidents.severity.low': 'Low',

  'incidents.type.defacement': 'Defacement',
  'incidents.type.downtime': 'Downtime',
  'incidents.type.sslExpiry': 'SSL expiry',
  'incidents.type.sslWarning': 'SSL warning',

  // ── Groups ──────────────────────────────────────────────────────────
  'groups.title': 'Groups',
  'groups.add': 'Add group',
  'groups.delete': 'Delete group',
  'groups.name': 'Group name',
  'groups.contactEmail': 'Contact email',
  'groups.save': 'Save group',
  'groups.placeholder.notes': 'Internal notes about this group…',

  // ── Team ────────────────────────────────────────────────────────────
  'team.title': 'Team',
  'team.kicker': 'Operators',
  'team.invite': 'Invite team member',
  'team.inviteLink': 'Invite link',
  'team.invitationCreated': 'Invitation created',
  'team.expired': 'Expired',
  'team.role': 'Role',
  'team.placeholder.email': 'colleague@example.com',
  'team.member.one': 'member',
  'team.member.other': 'members',

  // ── Billing ─────────────────────────────────────────────────────────
  'billing.title': 'Billing & plans',
  'billing.kicker': 'Billing',
  'billing.currentPlan': 'Current plan',
  'billing.invoiceHistory': 'Invoice history',
  'billing.viewAllInvoices': 'View all invoices',
  'billing.whatChanges': 'What changes',
  'billing.whatsappEnabled': 'WhatsApp alerts enabled',
  'billing.whatsappDisabled': 'WhatsApp alerts will be disabled',
  'billing.pdfEnabled': 'Weekly PDF reports enabled',
  'billing.pdfDisabled': 'Weekly PDF reports will be disabled',

  'billing.plan.starter': 'Starter',
  'billing.plan.professional': 'Professional',
  'billing.plan.enterprise': 'Enterprise',
  'billing.status.active': 'Active',
  'billing.status.trialing': 'Trialing',
  'billing.status.pastDue': 'Past due',
  'billing.status.canceled': 'Canceled',

  // ── Invoices ────────────────────────────────────────────────────────
  'invoices.title': 'Invoice history',
  'invoices.kicker': 'Billing',

  // ── Dashboard ───────────────────────────────────────────────────────
  'dashboard.title': 'Dashboard',
  'dashboard.kicker': 'Overview',
  'dashboard.incidentActivity': 'Incident activity',
  'dashboard.recentAlerts': 'Recent alerts',
  'dashboard.domainStatusMap': 'Domain status map',
  'dashboard.chartPeriod': 'Chart period',

  // ── Admin ───────────────────────────────────────────────────────────
  'admin.overview': 'Admin overview',
  'admin.allDomains': 'All domains',
  'admin.allIncidents': 'All incidents',
  'admin.allWorkspaces': 'All workspaces',
  'admin.domainStatus': 'Domain status',
  'admin.planDistribution': 'Plan distribution',

  // ── Empty states ────────────────────────────────────────────────────
  'empty.domains': 'No domains monitored yet',
  'empty.incidents': 'No incidents found',
  'empty.groups': 'No groups yet',
  'empty.invoices': 'No invoices yet',
  'empty.team': 'No team members yet',
};
