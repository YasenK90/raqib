'use strict';

// Flat, dot-namespaced keys — NOT nested objects. Flat keys make the
// missing-key check a single lookup and keep this file greppable against
// call sites.
//
// Two audiences, two locale sources, deliberately kept apart:
//   errors.* / validation.*  → rendered with req.locale, the caller's own UI
//                              language (profiles.locale, resolved by requireAuth)
//   alerts.*                 → rendered with workspace.locale, the shared
//                              notification language from Settings. One shared
//                              inbox cannot receive two languages.
module.exports = {
    // ── Generic ─────────────────────────────────────────────────────────
    'errors.generic.internal': 'Something went wrong. Please try again.',
    'errors.generic.badRequest': 'Bad Request',
    'errors.generic.unauthorized': 'Unauthorized',
    'errors.generic.forbidden': 'Forbidden',
    'errors.generic.notFound': 'Not Found',
    'errors.generic.conflict': 'Conflict',
    'errors.generic.tooManyRequests': 'Too Many Requests',
    'errors.generic.notFoundRoute': 'The requested endpoint does not exist.',
    'errors.generic.rateLimited': 'Too many requests. Try again in {seconds}s.',

    // ── Auth ────────────────────────────────────────────────────────────
    'errors.auth.credentialsRequired': 'email, password, and workspace_name are required.',
    'errors.auth.passwordTooShort': 'Password must be at least 8 characters.',
    'errors.auth.emailTaken': 'An account with this email already exists.',
    'errors.auth.signupFailed': 'Unable to create account. Please try again.',
    'errors.auth.loginRequired': 'email and password are required.',
    'errors.auth.invalidCredentials': 'Invalid email or password.',
    'errors.auth.loginFailed': 'Unable to sign in. Please try again.',
    'errors.auth.emailRequired': 'email is required.',
    'errors.auth.resetFailed': 'Unable to send the reset link. Please try again.',
    'errors.auth.refreshTokenRequired': 'refresh_token is required.',
    'errors.auth.refreshFailed': 'Session expired. Please sign in again.',
    'errors.auth.profileFetchFailed': 'Failed to fetch profile.',
    'errors.auth.workspacesFetchFailed': 'Failed to fetch workspaces.',
    'errors.auth.noFieldsToUpdate': 'No valid fields to update.',
    'errors.auth.unsupportedLocale': 'Unsupported locale.',
    'errors.auth.workspaceUpdateFailed': 'Failed to update workspace.',
    'errors.auth.profileUpdateFailed': 'Failed to update profile.',
    'errors.auth.missingToken': 'Authentication required.',
    'errors.auth.invalidToken': 'Invalid or expired session.',
    'errors.auth.workspaceHeaderRequired': 'X-Workspace-Id header is required.',
    'errors.auth.notAMember': 'You do not have access to this workspace.',
    'errors.auth.insufficientRole': 'This action requires a higher role.',
    'errors.auth.adminOnly': 'Administrator access required.',

    // ── Workspaces / groups ─────────────────────────────────────────────
    'errors.groups.fetchFailed': 'Failed to fetch groups.',
    'errors.groups.notFound': 'Group not found.',
    'errors.groups.nameRequired': 'name is required.',
    'errors.groups.createFailed': 'Failed to create group.',
    'errors.groups.updateFailed': 'Failed to update group.',
    'errors.groups.deleteFailed': 'Failed to delete group.',
    'errors.groups.noFieldsToUpdate': 'No valid fields to update.',

    // ── Domains ─────────────────────────────────────────────────────────
    'errors.domains.fetchFailed': 'Failed to fetch domains.',
    'errors.domains.notFound': 'Domain not found.',
    'errors.domains.urlRequired': 'url is required.',
    'errors.domains.invalidUrl': 'That does not look like a valid URL.',
    'errors.domains.limitReached': 'Domain limit reached ({limit}). Upgrade your plan.',
    'errors.domains.alreadyExists': 'That domain is already being monitored.',
    'errors.domains.createFailed': 'Failed to add domain.',
    'errors.domains.updateFailed': 'Failed to update domain.',
    'errors.domains.deleteFailed': 'Failed to delete domain.',
    'errors.domains.intervalTooShort': 'Your plan’s minimum check interval is {min} seconds.',
    'errors.domains.checkFailed': 'Failed to queue the check.',
    'errors.domains.uptimeFailed': 'Failed to fetch uptime history.',
    'errors.domains.blockedTarget': 'That address cannot be monitored.',
    'errors.domains.noFieldsToUpdate': 'No valid fields to update.',

    // ── Baselines ───────────────────────────────────────────────────────
    'errors.baselines.notFound': 'No baseline has been captured yet.',
    'errors.baselines.fetchFailed': 'Failed to fetch the baseline.',
    'errors.baselines.resetFailed': 'Failed to reset the baseline.',
    'errors.baselines.captureFailed': 'Could not capture a screenshot of that page.',

    // ── Incidents / notifications ───────────────────────────────────────
    'errors.incidents.fetchFailed': 'Failed to fetch incidents.',
    'errors.incidents.statsFailed': 'Failed to fetch statistics.',
    'errors.incidents.invalidId': 'That incident id is not valid.',
    'errors.incidents.notFound': 'Incident not found.',
    'errors.incidents.alreadyResolved': 'This incident has already been resolved.',
    'errors.incidents.invalidResolution': 'Resolution must be either "accepted" or "false_positive".',
    'errors.incidents.notManuallyResolvable': 'Only defacement incidents are resolved by hand — the rest close themselves when the condition clears.',
    'errors.incidents.acknowledgeFailed': 'Failed to acknowledge the incident.',
    'errors.incidents.resolveFailed': 'Failed to resolve the incident.',
    'errors.maintenance.fetchFailed': 'Failed to load maintenance windows.',
    'errors.maintenance.createFailed': 'Failed to create the maintenance window.',
    'errors.maintenance.updateFailed': 'Failed to update the maintenance window.',
    'errors.maintenance.deleteFailed': 'Failed to delete the maintenance window.',
    'errors.maintenance.notFound': 'Maintenance window not found.',
    'errors.maintenance.invalidId': 'That maintenance window id is not valid.',
    'errors.maintenance.noFields': 'No fields to update.',
    'errors.alerts.invalidPrefs': 'Those alert preferences are not valid.',
    'errors.notifications.fetchFailed': 'Failed to fetch notifications.',
    'errors.notifications.markReadFailed': 'Failed to mark notifications as read.',

    // ── Invitations ─────────────────────────────────────────────────────
    'errors.invites.emailRequired': 'email is required.',
    'errors.invites.invalidRole': 'role must be one of: admin, member.',
    'errors.invites.adminCanOnlyInviteMembers': 'Admins may only invite members.',
    'errors.invites.alreadyMember': 'That person is already a member of this workspace.',
    'errors.invites.alreadyInvited': 'An invitation is already pending for that address.',
    'errors.invites.createFailed': 'Failed to create the invitation.',
    'errors.invites.fetchFailed': 'Failed to fetch invitations.',
    'errors.invites.notFound': 'Invitation not found.',
    'errors.invites.revokeFailed': 'Failed to revoke the invitation.',
    'errors.invites.tokenRequired': 'token is required.',
    'errors.invites.invalidToken': 'That invitation link is not valid.',
    'errors.invites.expired': 'That invitation has expired.',
    'errors.invites.emailMismatch': 'This invitation was sent to a different email address.',
    'errors.invites.acceptFailed': 'Failed to accept the invitation.',

    // ── Billing ─────────────────────────────────────────────────────────
    'errors.billing.stateFailed': 'Failed to fetch billing details.',
    'errors.billing.planRequired': 'plan_tier is required.',
    'errors.billing.invalidPlan': 'Unknown plan.',
    'errors.billing.alreadyOnPlan': 'You are already on that plan.',
    'errors.billing.checkoutFailed': 'Could not start checkout. Please try again.',
    'errors.billing.noPaymentMethod': 'No saved payment method on file.',
    'errors.billing.cancelFailed': 'Failed to cancel the subscription.',
    'errors.billing.reactivateFailed': 'Failed to reactivate the subscription.',
    'errors.billing.notCancelled': 'This subscription is not scheduled for cancellation.',
    'errors.billing.invoicesFailed': 'Failed to fetch invoices.',
    'errors.billing.webhookFailed': 'Webhook processing failed.',

    // ── Admin ───────────────────────────────────────────────────────────
    'errors.admin.statsFailed': 'Failed to fetch platform statistics.',
    'errors.admin.workspacesFailed': 'Failed to fetch workspaces.',
    'errors.admin.workspaceNotFound': 'Workspace not found.',
    'errors.admin.workspaceUpdateFailed': 'Failed to update workspace.',
    'errors.admin.domainsFailed': 'Failed to fetch domains.',
    'errors.admin.incidentsFailed': 'Failed to fetch incidents.',
    'errors.admin.noFieldsToUpdate': 'No valid fields to update.',
    'errors.admin.workspaceFetchFailed': 'Failed to fetch the workspace.',

    // ── Additional auth cases ───────────────────────────────────────────
    'errors.auth.serviceUnavailable': 'The authentication service is unavailable. Please try again.',
    'errors.auth.invalidWorkspaceId': 'That workspace id is not valid.',
    'errors.auth.profileNotFound': 'Profile not found.',
    'errors.auth.workspaceValidationFailed': 'Could not verify workspace access.',
    'errors.auth.cannotUpdateWorkspace': 'You do not have permission to update this workspace.',
    'errors.auth.noRefreshToken': 'No refresh token available. Please sign in again.',
    'errors.auth.tokenExpired': 'That link is invalid or has expired.',
    'errors.auth.malformedAuthHeader': 'Missing or invalid Authorization header.',

    // ── Additional domain cases ─────────────────────────────────────────
    'errors.domains.fetchOneFailed': 'Failed to fetch the domain.',
    'errors.domains.schemeNotAllowed': 'Only HTTP and HTTPS URLs are allowed.',
    'errors.domains.paused': 'This domain is paused. Activate it before running a check.',
    'errors.domains.serviceUnavailable': 'Service temporarily unavailable. Please try again shortly.',
    'errors.domains.queueBusy': 'The system is busy processing checks. Please try again shortly.',
    'errors.domains.subscriptionInactive': 'Your subscription is inactive. Update your billing to add domains.',
    'errors.domains.invalidInterval': 'The check interval must be a whole number of seconds between 30 and 86400.',

    // ── Additional billing cases ────────────────────────────────────────
    'errors.billing.cancellationPending': 'A cancellation is already pending.',
    'errors.billing.onlyActiveCancellable': 'Only active subscriptions can be cancelled.',
    'errors.billing.invalidTargetTier': 'That target plan is not valid.',

    // ── Additional invitation cases ─────────────────────────────────────
    'errors.invites.ownerOnlyInvitesAdmins': 'Only owners can invite admins.',
    'errors.invites.invalidInviteId': 'That invitation id is not valid.',
    'errors.invites.selfAlreadyMember': 'You are already a member of this workspace.',

    // ── Additional group cases ──────────────────────────────────────────
    'errors.groups.fetchOneFailed': 'Failed to fetch the group.',
    'errors.groups.nameTooLong': 'Group name is required and must be 255 characters or fewer.',
    'errors.groups.emailTooLong': 'Email must be 255 characters or fewer.',
    'errors.groups.phoneTooLong': 'Phone must be 30 characters or fewer.',
    'errors.groups.notesTooLong': 'Notes must be 5000 characters or fewer.',

    // ── Success confirmations ───────────────────────────────────────────
    // Also user-facing: the frontend surfaces `message` on success too.
    'messages.auth.loggedOut': 'Signed out.',
    'messages.auth.resetLinkSent': 'If an account exists for this email, a password reset link is on its way.',
    'messages.domains.removed': 'Domain removed.',
    'messages.domains.checkEnqueued': 'Check queued. Results will appear in the incidents list shortly.',
    'messages.groups.removed': 'Group removed.',
    'messages.invites.revoked': 'Invitation revoked.',
    'messages.billing.cancelScheduled': 'Your subscription will be cancelled at the end of the current billing period.',
    'messages.billing.reactivated': 'Your subscription will continue as normal.',
    'messages.billing.downgradeScheduled': 'The change to {plan} takes effect at the end of your current billing period.',
    'messages.invites.joined': 'You have joined {workspace} as {role}.',
    'messages.invites.workspaceFallback': 'the workspace',

    // ── Alerts ──────────────────────────────────────────────────────────
    // Rendered with workspace.locale, not the caller's locale: these go to a
    // shared inbox or WhatsApp number, which has one language.
    'alerts.type.downtime': 'Downtime',
    'alerts.type.defacement': 'Defacement',
    'alerts.type.sslExpiry': 'SSL expired',
    'alerts.type.sslWarning': 'SSL warning',

    'alerts.severity.critical': 'Critical',
    'alerts.severity.high': 'High',
    'alerts.severity.medium': 'Medium',
    'alerts.severity.low': 'Low',

    'alerts.email.subject': '[{severity}] {type} — {domain}',
    'alerts.email.heading': 'Incident detected',
    'alerts.email.intro': 'An automated check has detected an issue with one of your monitored domains.',
    'alerts.email.label.domain': 'Domain',
    'alerts.email.label.type': 'Type',
    'alerts.email.label.severity': 'Severity',
    'alerts.email.label.details': 'Details',
    'alerts.email.label.detectedAt': 'Detected at',
    'alerts.email.label.screenshot': 'Screenshot',
    'alerts.email.screenshotAlt': 'Incident screenshot',
    'alerts.email.cta': 'View in dashboard',
    'alerts.email.footer': 'Sentinel — automated monitoring alert for {workspace}. Do not reply to this email.',
    'alerts.email.resolved.badge': 'Resolved',
    'alerts.email.resolved.subject': 'Resolved: {type} — {domain}',
    'alerts.email.resolved.heading': 'Incident resolved',
    'alerts.email.resolved.intro': 'The {type} issue on this domain has cleared. No action is needed.',
    'alerts.email.resolved.label.resolvedAt': 'Resolved at',
    'alerts.email.resolved.cta': 'View history',
    'alerts.detail.variance': 'Visual variance: {value}%',
    'alerts.detail.statusCode': 'Status code: {code}',
    'alerts.detail.timeout': 'Timeout',

    'alerts.whatsapp.title': 'DEFACEMENT ALERT',
    'alerts.whatsapp.domain': 'Domain',
    'alerts.whatsapp.variance': 'Variance',
    'alerts.whatsapp.workspace': 'Workspace',
    'alerts.whatsapp.time': 'Time',
    'alerts.whatsapp.action': 'Immediate investigation required. The visual fingerprint of this website has changed beyond the safe threshold.',
};
