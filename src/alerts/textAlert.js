'use strict';

// ============================================================================
// Text alert composer
// ----------------------------------------------------------------------------
// One vocabulary, three renderers. WhatsApp (text branch), Slack and Telegram
// all present the same fields the incident email renders — domain, type,
// severity, the one detail that matters, workspace, time — and all three follow
// the workspace's notification language. Composition lives here so the channel
// transports cannot drift apart.
//
// Conventions carried over from the WhatsApp image caption: Gregorian calendar
// in Dubai time for both locales (operators match alerts against server logs
// and vendor dashboards, so a Hijri date would make that harder, not easier),
// Latin digits, and LTR isolates around machine-readable values so an RTL
// caption cannot reorder them.
// ============================================================================

const { t, DEFAULT_LOCALE } = require('../i18n');

const TYPE_KEYS = {
    downtime: 'alerts.type.downtime',
    defacement: 'alerts.type.defacement',
    ssl_expiry: 'alerts.type.sslExpiry',
    ssl_warning: 'alerts.type.sslWarning',
    dns_change: 'alerts.type.dnsChange',
    domain_expiry: 'alerts.type.domainExpiry',
    whois_change: 'alerts.type.whoisChange',
    vulnerable_stack: 'alerts.type.vulnerableStack',
};

const SEVERITY_KEYS = {
    critical: 'alerts.severity.critical',
    high: 'alerts.severity.high',
    medium: 'alerts.severity.medium',
    low: 'alerts.severity.low',
};

function dubaiTimestamp(locale) {
    return new Date().toLocaleString(
        locale === 'ar' ? 'ar-AE-u-ca-gregory-nu-latn' : 'en-AE',
        { timeZone: 'Asia/Dubai' }
    );
}

/**
 * Compose the shared text-alert body.
 *
 * @param {Object} args
 * @param {string} [args.locale] — the workspace's notification language
 * @param {string} args.domainUrl
 * @param {Object} args.incident — { type, severity, details }
 * @param {string} args.workspaceName
 * @param {boolean} [args.bold=true] — wrap labels in *asterisks* (WhatsApp's
 *   markdown). Slack and Telegram get the plain form: their markdown dialects
 *   differ from each other, and a wrong parse_mode garbles the alert.
 * @returns {string}
 */
function composeIncidentText({
    locale = DEFAULT_LOCALE, domainUrl, incident, workspaceName, bold = true
}) {
    const tr = (key, params) => t(key, locale, params);
    const wrap = (s) => (bold ? `*${s}*` : s);
    const label = (key) => (bold ? `*${tr(key)}:*` : `${tr(key)}:`);
    const ltr = (s) => (locale === 'ar' ? `\u2066${s}\u2069` : String(s));
    const timestamp = dubaiTimestamp(locale);

    const typeLabel = TYPE_KEYS[incident.type]
        ? tr(TYPE_KEYS[incident.type])
        : incident.type.replace(/_/g, ' ');
    const severityLabel = SEVERITY_KEYS[incident.severity]
        ? tr(SEVERITY_KEYS[incident.severity])
        : incident.severity;

    // Mirror the email's detail line: the one fact that matters per type.
    let detailLine = '';
    if (incident.type === 'downtime') {
        detailLine = tr('alerts.detail.statusCode', {
            code: incident.details?.status_code || tr('alerts.detail.timeout')
        });
    } else if (incident.details?.message) {
        detailLine = incident.details.message;
    }

    return [
        `🚨 ${wrap(tr('alerts.text.alertTitle'))}`,
        '',
        `${label('alerts.text.domain')} ${ltr(domainUrl)}`,
        `${label('alerts.text.type')} ${typeLabel}`,
        `${label('alerts.text.severity')} ${severityLabel}`,
        ...(detailLine ? [`${label('alerts.text.detail')} ${detailLine}`] : []),
        `${label('alerts.text.workspace')} ${workspaceName}`,
        `${label('alerts.text.time')} ${ltr(timestamp)}`,
        '',
        `⚠ ${tr('alerts.text.generalAction')}`
    ].join('\n');
}

/**
 * Compose the shared recovery receipt. Plain by rule: a recovery is "it is
 * fixed", not an alarm — same wording discipline as the recovery email.
 */
function composeRecoveryText({ locale = DEFAULT_LOCALE, domainUrl, incident }) {
    const tr = (key) => t(key, locale);
    const typeLabel = TYPE_KEYS[incident.type]
        ? tr(TYPE_KEYS[incident.type])
        : incident.type.replace(/_/g, ' ');
    return `✅ ${tr('alerts.text.recovered')} — ${typeLabel}: ${domainUrl}`;
}

module.exports = { composeIncidentText, composeRecoveryText };
