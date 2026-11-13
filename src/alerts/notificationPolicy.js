'use strict';

// ============================================================================
// Notification policy
// ----------------------------------------------------------------------------
// Whether an alert goes out, and on which channels. Pure — no database, no
// transports, no clock of its own — so every rule below is testable against a
// fixed instant in a named timezone. Anything that reads `Date.now()` internally
// is a rule that passes until 22:00.
//
// Two ideas shape it.
//
// A maintenance window is the operator saying "I am changing this on purpose".
// It outranks everything, including a critical incident, because during a deploy
// a critical alert is exactly what the window was created to prevent. Quiet hours
// are a weaker statement — "I am asleep" — and can be overridden for critical.
//
// Suppression stops the notification, never the incident. The record is always
// written with a reason, so the UI can explain the silence. An unrecorded outage
// silently becomes uptime, and hiding a change made during a window defeats the
// point of scheduling one.
// ============================================================================

// Permissive on purpose. Adding suppression must not mute a workspace that never
// asked for it, so an install with no preferences behaves exactly as it did before
// this layer existed.
const DEFAULT_PREFS = Object.freeze({
    email: true,
    whatsapp: true,
    slack: true,
    telegram: true,
    webhook: true,
    min_severity: 'low',
    quiet_hours: null
});

const SUPPRESSION = Object.freeze({
    OK: 'ok',
    MAINTENANCE_WINDOW: 'maintenance_window',
    QUIET_HOURS: 'quiet_hours',
    BELOW_SEVERITY_THRESHOLD: 'below_severity_threshold',
    CHANNEL_DISABLED: 'channel_disabled'
});

const SEVERITY_ORDER = ['low', 'medium', 'high', 'critical'];
// Order matters for tests and docs only — the policy filters booleans, and
// dispatch's reachability check decides what is actually sendable.
const CHANNELS = ['email', 'whatsapp', 'slack', 'telegram', 'webhook'];

const DEFAULT_TIMEZONE = process.env.ALERT_TIMEZONE || 'Asia/Dubai';

// ── Local time, without a date library ──────────────────────────────────────
// Intl carries the tz database, so this needs no dependency and stays correct
// across DST transitions — which matters because "the 02:00 slot" must not drift
// by an hour when the clocks change.

const WEEKDAY_TO_ISO = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 };

/** @typedef {{minutes: number, weekday: number|null}} LocalParts */

/**
 * Minutes since local midnight, plus the local ISO weekday, in `timeZone`.
 * @param {Date} date
 * @param {string} [timeZone]
 * @returns {LocalParts}
 */
function localParts(date, timeZone) {
    const parts = new Intl.DateTimeFormat('en-GB', {
        timeZone: timeZone || DEFAULT_TIMEZONE,
        hourCycle: 'h23',
        weekday: 'short',
        hour: '2-digit',
        minute: '2-digit'
    }).formatToParts(date);

    /** @param {string} type @returns {string|undefined} */
    const get = (type) => parts.find(p => p.type === type)?.value;

    const hour = get('hour');
    const minute = get('minute');
    const weekdayShort = get('weekday');
    return {
        // The formatter is configured for h23 hour + 2-digit minute — both
        // parts are always present for a real Date.
        minutes: parseInt(/** @type {string} */ (hour), 10) * 60 + parseInt(/** @type {string} */ (minute), 10),
        weekday: weekdayShort ? WEEKDAY_TO_ISO[/** @type {keyof typeof WEEKDAY_TO_ISO} */ (weekdayShort)] ?? null : null
    };
}

/** `"HH:MM"` or `"HH:MM:SS"` to minutes since midnight. */
/**
 * @param {string|undefined} value
 * @returns {number|null}
 */
function toMinutes(value) {
    if (typeof value !== 'string') return null;
    const [h, m] = value.split(':');
    const hours = parseInt(h, 10);
    const mins = parseInt(m, 10);
    if (!Number.isFinite(hours) || !Number.isFinite(mins)) return null;
    return hours * 60 + mins;
}

/**
 * Is `minutes` inside `[start, end)`, where a start after the end means the range
 * crosses midnight?
 */
/**
 * @param {number} minutes
 * @param {number|null} start
 * @param {number|null} end
 * @returns {boolean}
 */
function inRange(minutes, start, end) {
    if (start === null || end === null) return false;
    if (start === end) return false;
    return start < end
        ? minutes >= start && minutes < end
        : minutes >= start || minutes < end;
}

// ── Maintenance windows ─────────────────────────────────────────────────────

/** @typedef {{ is_active?: boolean, recurrence?: string, starts_at?: string, ends_at?: string, start_time?: string, end_time?: string, timezone?: string, days_of_week?: number[] }} MaintenanceWindow */

/**
 * @param {MaintenanceWindow|null} window — a row from `maintenance_windows`
 * @param {Date} now
 * @returns {boolean}
 */
function isInMaintenanceWindow(window, now) {
    if (!window || window.is_active === false) return false;

    if (window.recurrence === 'once') {
        if (!window.starts_at || !window.ends_at) return false;
        const t = now.getTime();
        // Half-open: a window ending at 04:00 does not suppress the 04:00 check.
        return t >= new Date(window.starts_at).getTime()
            && t < new Date(window.ends_at).getTime();
    }

    const start = toMinutes(window.start_time);
    const end = toMinutes(window.end_time);
    if (start === null || end === null) return false;

    const { minutes, weekday } = localParts(now, window.timezone);
    // An unresolvable weekday (malformed locale data) means the weekly window
    // simply does not match today — suppress nothing.
    if (weekday == null) return false;
    if (!inRange(minutes, start, end)) return false;

    if (window.recurrence !== 'weekly') return true;

    const days = Array.isArray(window.days_of_week) ? window.days_of_week.map(Number) : [];
    if (days.length === 0) return false;

    // The weekday is the day the window *opened*. A Saturday 23:00-01:00 window is
    // still the Saturday window at 00:30 on Sunday.
    const crossesMidnight = start > end;
    const effectiveWeekday = (crossesMidnight && minutes < end)
        ? (weekday === 1 ? 7 : weekday - 1)
        : weekday;

    return days.includes(effectiveWeekday);
}

/**
 * @param {MaintenanceWindow[]} windows
 * @param {Date} now
 * @returns {MaintenanceWindow|null}
 */
function activeWindow(windows, now) {
    return (windows || []).find(w => isInMaintenanceWindow(w, now)) || null;
}

// ── Quiet hours ─────────────────────────────────────────────────────────────

/** @typedef {{ start?: string, end?: string, timezone?: string, override_critical?: boolean }} QuietHours */

/**
 * @param {QuietHours|null} quietHours
 * @param {Date} now
 * @returns {boolean}
 */
function isInQuietHours(quietHours, now) {
    if (!quietHours) return false;
    const start = toMinutes(quietHours.start);
    const end = toMinutes(quietHours.end);
    if (start === null || end === null) return false;

    const { minutes } = localParts(now, quietHours.timezone);
    return inRange(minutes, start, end);
}

// ── Preferences ─────────────────────────────────────────────────────────────

/**
 * Shallow-merge domain preferences over workspace preferences over the defaults.
 *
 * Shallow on purpose: every field is a scalar or the single `quiet_hours` object,
 * and a deep merge would let a domain inherit half a quiet-hours definition —
 * a start time with no end — which is worse than inheriting none of it.
 */
/**
 * @param {Object|null} workspacePrefs
 * @param {Object|null} domainPrefs
 * @returns {Object}
 */
function mergePrefs(workspacePrefs, domainPrefs) {
    return {
        ...DEFAULT_PREFS,
        ...(workspacePrefs || {}),
        ...(domainPrefs || {})
    };
}

// ── The decision ────────────────────────────────────────────────────────────

/**
 * @param {Object} args
 * @param {Object} args.incident — { type, severity, status }
 * @param {Object} args.prefs — already merged, from mergePrefs()
 * @param {Array}  args.windows — candidate maintenance windows for this domain
 * @param {Date}   args.now
 * @param {'opened'|'resolved'} [args.event='opened']
 * @returns {{notify: boolean, reason: string, channels: string[], window?: Object}}
 */
/**
 * @param {Object} args
 * @param {{ type: string, severity: string, status: string }} args.incident
 * @param {Object|null} args.prefs — already merged, from mergePrefs()
 * @param {MaintenanceWindow[]} args.windows — candidate maintenance windows
 * @param {Date} args.now
 * @param {'opened'|'resolved'} [args.event='opened']
 * @returns {{notify: boolean, reason: string, channels: string[], window?: MaintenanceWindow}}
 */
function shouldNotify({ incident, prefs, windows, now, event = 'opened' }) {
    const merged = /** @type {Record<string, any>} */ (prefs || DEFAULT_PREFS);
    const channels = CHANNELS.filter(channel => merged[channel] !== false);

    // A window outranks everything. The operator has said they are changing this
    // on purpose, and a critical alert is precisely what they scheduled it to stop.
    const window = activeWindow(windows, now);
    if (window) {
        return { notify: false, reason: SUPPRESSION.MAINTENANCE_WINDOW, channels: [], window };
    }

    if (channels.length === 0) {
        return { notify: false, reason: SUPPRESSION.CHANNEL_DISABLED, channels: [] };
    }

    // "It is fixed" is the one message nobody minds receiving out of hours, and
    // withholding it leaves an operator believing a site is still down. Severity
    // thresholds and quiet hours are about noise, and a recovery is not noise.
    if (event === 'resolved') {
        return { notify: true, reason: SUPPRESSION.OK, channels };
    }

    const severityIndex = SEVERITY_ORDER.indexOf(incident?.severity);
    const thresholdIndex = SEVERITY_ORDER.indexOf(merged.min_severity);
    if (severityIndex >= 0 && thresholdIndex > severityIndex) {
        return { notify: false, reason: SUPPRESSION.BELOW_SEVERITY_THRESHOLD, channels: [] };
    }

    if (isInQuietHours(merged.quiet_hours, now)) {
        const critical = incident?.severity === 'critical';
        if (!(critical && merged.quiet_hours.override_critical)) {
            return { notify: false, reason: SUPPRESSION.QUIET_HOURS, channels: [] };
        }
    }

    return { notify: true, reason: SUPPRESSION.OK, channels };
}

module.exports = {
    shouldNotify,
    mergePrefs,
    isInMaintenanceWindow,
    isInQuietHours,
    activeWindow,
    localParts,
    DEFAULT_PREFS,
    SUPPRESSION,
    SEVERITY_ORDER,
    CHANNELS,
    DEFAULT_TIMEZONE
};
