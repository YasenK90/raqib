'use strict';

// ============================================================================
// Alert preference validation
// ----------------------------------------------------------------------------
// Preferences are JSONB, which means the database will accept any shape at all.
// A typo like `whatsap: false` would save cleanly and then silently do nothing,
// and the operator would find out during an incident. So the shape is enforced
// here, at the only boundary it enters through.
//
// Shared by the workspace and domain update handlers so the two cannot drift.
// ============================================================================

const { SEVERITY_ORDER, CHANNELS } = require('../alerts/notificationPolicy');

const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

/**
 * @param {*} value — the caller's `alert_prefs`
 * @returns {{ok: true, value: Object|null} | {ok: false, error: string}}
 */
function validateAlertPrefs(value) {
    // Explicit null is meaningful: it clears the override and returns to inheriting.
    if (value === null) return { ok: true, value: null };

    if (typeof value !== 'object' || Array.isArray(value)) {
        return { ok: false, error: 'alert_prefs must be an object or null' };
    }

    const known = new Set([...CHANNELS, 'min_severity', 'quiet_hours']);
    const unknown = Object.keys(value).filter(key => !known.has(key));
    if (unknown.length > 0) {
        // Rejected rather than ignored: a silently dropped key is the failure mode
        // this function exists to prevent.
        return { ok: false, error: `Unknown alert preference: ${unknown.join(', ')}` };
    }

    /** @type {Record<string, any>} */
    const clean = {};

    for (const channel of CHANNELS) {
        if (value[channel] === undefined) continue;
        if (typeof value[channel] !== 'boolean') {
            return { ok: false, error: `${channel} must be true or false` };
        }
        clean[channel] = value[channel];
    }

    if (value.min_severity !== undefined) {
        if (!SEVERITY_ORDER.includes(value.min_severity)) {
            return { ok: false, error: `min_severity must be one of ${SEVERITY_ORDER.join(', ')}` };
        }
        clean.min_severity = value.min_severity;
    }

    if (value.quiet_hours !== undefined) {
        if (value.quiet_hours === null) {
            clean.quiet_hours = null;
        } else {
            const qh = value.quiet_hours;
            if (typeof qh !== 'object' || Array.isArray(qh)) {
                return { ok: false, error: 'quiet_hours must be an object or null' };
            }
            if (!TIME_RE.test(qh.start || '') || !TIME_RE.test(qh.end || '')) {
                return { ok: false, error: 'quiet_hours.start and quiet_hours.end must be HH:MM' };
            }
            if (qh.start === qh.end) {
                // A zero-length range would read as "never quiet" while looking set.
                return { ok: false, error: 'quiet_hours.start and quiet_hours.end must differ' };
            }
            if (qh.timezone !== undefined && !isValidTimezone(qh.timezone)) {
                return { ok: false, error: 'quiet_hours.timezone is not a recognised IANA timezone' };
            }
            if (qh.override_critical !== undefined && typeof qh.override_critical !== 'boolean') {
                return { ok: false, error: 'quiet_hours.override_critical must be true or false' };
            }

            clean.quiet_hours = {
                start: qh.start,
                end: qh.end,
                ...(qh.timezone !== undefined ? { timezone: qh.timezone } : {}),
                ...(qh.override_critical !== undefined ? { override_critical: qh.override_critical } : {})
            };
        }
    }

    return { ok: true, value: clean };
}

/**
 * Ask Intl, rather than carrying a list that goes stale.
 */
/**
 * @param {string} timezone
 * @returns {boolean}
 */
function isValidTimezone(timezone) {
    if (typeof timezone !== 'string' || timezone.length === 0) return false;
    try {
        new Intl.DateTimeFormat('en-GB', { timeZone: timezone });
        return true;
    } catch {
        return false;
    }
}

module.exports = { validateAlertPrefs, isValidTimezone, TIME_RE };
