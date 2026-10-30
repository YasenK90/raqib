'use strict';

// The tricky parts here are all about time, so the tests are written against
// fixed instants in named timezones rather than "now". Anything that depends on
// the clock is a test that passes until 22:00.

const {
    shouldNotify,
    mergePrefs,
    isInMaintenanceWindow,
    isInQuietHours,
    DEFAULT_PREFS,
    SUPPRESSION
} = require('../../src/alerts/notificationPolicy');

const at = (iso) => new Date(iso);

const openDefacement = {
    type: 'defacement',
    severity: 'critical',
    status: 'open'
};

describe('mergePrefs', () => {
    it('falls back to the built-in defaults when nothing is set', () => {
        expect(mergePrefs(null, null)).toEqual(DEFAULT_PREFS);
    });

    it('is permissive by default — an untouched install behaves as it did before', () => {
        // Adding suppression must not silently mute an existing workspace.
        expect(DEFAULT_PREFS.email).toBe(true);
        expect(DEFAULT_PREFS.whatsapp).toBe(true);
        expect(DEFAULT_PREFS.min_severity).toBe('low');
        expect(DEFAULT_PREFS.quiet_hours).toBeNull();
    });

    it('lets a domain override a workspace field without discarding the rest', () => {
        const merged = mergePrefs(
            { email: true, whatsapp: false, min_severity: 'medium' },
            { whatsapp: true }
        );
        expect(merged.whatsapp).toBe(true);
        expect(merged.email).toBe(true);
        expect(merged.min_severity).toBe('medium');
    });

    it('treats an explicit false as an override, not as absent', () => {
        expect(mergePrefs({ email: true }, { email: false }).email).toBe(false);
    });
});

describe('isInMaintenanceWindow — once', () => {
    const window = {
        recurrence: 'once',
        starts_at: '2026-08-15T18:00:00.000Z',
        ends_at: '2026-08-15T22:00:00.000Z',
        is_active: true
    };

    it('matches inside the span', () => {
        expect(isInMaintenanceWindow(window, at('2026-08-15T20:00:00Z'))).toBe(true);
    });

    it('excludes the instant it ends — a window is half-open', () => {
        expect(isInMaintenanceWindow(window, at('2026-08-15T22:00:00Z'))).toBe(false);
        expect(isInMaintenanceWindow(window, at('2026-08-15T18:00:00Z'))).toBe(true);
    });

    it('does not match before or after', () => {
        expect(isInMaintenanceWindow(window, at('2026-08-15T17:59:00Z'))).toBe(false);
        expect(isInMaintenanceWindow(window, at('2026-08-16T01:00:00Z'))).toBe(false);
    });

    it('never matches when inactive', () => {
        expect(isInMaintenanceWindow({ ...window, is_active: false }, at('2026-08-15T20:00:00Z'))).toBe(false);
    });
});

describe('isInMaintenanceWindow — daily', () => {
    // 02:00-04:00 in Dubai (UTC+4) is 22:00-00:00 UTC the previous day.
    const window = {
        recurrence: 'daily',
        start_time: '02:00',
        end_time: '04:00',
        timezone: 'Asia/Dubai',
        is_active: true
    };

    it('matches the local clock range, not the UTC one', () => {
        expect(isInMaintenanceWindow(window, at('2026-08-14T23:00:00Z'))).toBe(true);  // 03:00 Dubai
        expect(isInMaintenanceWindow(window, at('2026-08-15T03:00:00Z'))).toBe(false); // 07:00 Dubai
    });

    it('handles a range that crosses local midnight', () => {
        const overnight = { ...window, start_time: '23:00', end_time: '01:00' };
        expect(isInMaintenanceWindow(overnight, at('2026-08-15T19:30:00Z'))).toBe(true);  // 23:30 Dubai
        expect(isInMaintenanceWindow(overnight, at('2026-08-15T20:30:00Z'))).toBe(true);  // 00:30 Dubai
        expect(isInMaintenanceWindow(overnight, at('2026-08-15T18:30:00Z'))).toBe(false); // 22:30 Dubai
    });

    it('respects a different timezone', () => {
        const london = { ...window, timezone: 'Europe/London' };  // 02:00-04:00 BST = 01:00-03:00 UTC
        expect(isInMaintenanceWindow(london, at('2026-08-15T02:00:00Z'))).toBe(true);
        expect(isInMaintenanceWindow(london, at('2026-08-14T23:00:00Z'))).toBe(false);
    });
});

describe('isInMaintenanceWindow — weekly', () => {
    // 2026-08-15 is a Saturday (ISO weekday 6).
    const saturday = {
        recurrence: 'weekly',
        start_time: '01:00',
        end_time: '05:00',
        days_of_week: [6],
        timezone: 'Asia/Dubai',
        is_active: true
    };

    it('matches only on the listed local weekday', () => {
        expect(isInMaintenanceWindow(saturday, at('2026-08-15T00:00:00Z'))).toBe(true);  // Sat 04:00 Dubai
        expect(isInMaintenanceWindow(saturday, at('2026-08-16T00:00:00Z'))).toBe(false); // Sun 04:00 Dubai
    });

    it('uses the local weekday, not the UTC one', () => {
        // 2026-08-14T22:00Z is Friday in UTC but Saturday 02:00 in Dubai.
        expect(isInMaintenanceWindow(saturday, at('2026-08-14T22:00:00Z'))).toBe(true);
    });

    it('accepts several weekdays', () => {
        const weekdays = { ...saturday, days_of_week: [1, 2, 3, 4, 5] };
        expect(isInMaintenanceWindow(weekdays, at('2026-08-15T00:00:00Z'))).toBe(false); // Saturday
        expect(isInMaintenanceWindow(weekdays, at('2026-08-17T00:00:00Z'))).toBe(true);  // Monday
    });
});

describe('isInQuietHours', () => {
    it('matches an overnight range in the configured timezone', () => {
        const quiet = { start: '22:00', end: '07:00', timezone: 'Asia/Dubai' };
        expect(isInQuietHours(quiet, at('2026-08-15T20:00:00Z'))).toBe(true);  // 00:00 Dubai
        expect(isInQuietHours(quiet, at('2026-08-15T02:00:00Z'))).toBe(true);  // 06:00 Dubai
    });

    it('is false outside the range', () => {
        const quiet = { start: '22:00', end: '07:00', timezone: 'Asia/Dubai' };
        expect(isInQuietHours(quiet, at('2026-08-15T08:00:00Z'))).toBe(false);  // 12:00 Dubai
    });

    it('is false when quiet hours are not configured', () => {
        expect(isInQuietHours(null, at('2026-08-15T20:00:00Z'))).toBe(false);
    });
});

describe('shouldNotify', () => {
    const base = { incident: openDefacement, prefs: DEFAULT_PREFS, windows: [], now: at('2026-08-15T12:00:00Z') };

    it('notifies on both channels by default', () => {
        const verdict = shouldNotify(base);
        expect(verdict.notify).toBe(true);
        expect(verdict.channels).toEqual(['email', 'whatsapp', 'slack', 'telegram', 'webhook']);
        expect(verdict.reason).toBe(SUPPRESSION.OK);
    });

    it('suppresses inside a maintenance window', () => {
        const verdict = shouldNotify({
            ...base,
            windows: [{
                recurrence: 'once',
                starts_at: '2026-08-15T11:00:00Z',
                ends_at: '2026-08-15T13:00:00Z',
                is_active: true
            }]
        });

        expect(verdict.notify).toBe(false);
        expect(verdict.reason).toBe(SUPPRESSION.MAINTENANCE_WINDOW);
    });

    it('ignores a window that has already passed', () => {
        const verdict = shouldNotify({
            ...base,
            windows: [{
                recurrence: 'once',
                starts_at: '2026-08-01T11:00:00Z',
                ends_at: '2026-08-01T13:00:00Z',
                is_active: true
            }]
        });
        expect(verdict.notify).toBe(true);
    });

    it('suppresses below the minimum severity', () => {
        const verdict = shouldNotify({
            ...base,
            incident: { ...openDefacement, severity: 'medium' },
            prefs: { ...DEFAULT_PREFS, min_severity: 'high' }
        });

        expect(verdict.notify).toBe(false);
        expect(verdict.reason).toBe(SUPPRESSION.BELOW_SEVERITY_THRESHOLD);
    });

    it('allows severity at exactly the threshold', () => {
        expect(shouldNotify({
            ...base,
            incident: { ...openDefacement, severity: 'high' },
            prefs: { ...DEFAULT_PREFS, min_severity: 'high' }
        }).notify).toBe(true);
    });

    it('drops a disabled channel but still notifies on the other', () => {
        const verdict = shouldNotify({
            ...base,
            prefs: { ...DEFAULT_PREFS, whatsapp: false }
        });

        expect(verdict.notify).toBe(true);
        expect(verdict.channels).toEqual(['email', 'slack', 'telegram', 'webhook']);
    });

    it('suppresses when every channel is off', () => {
        const verdict = shouldNotify({
            ...base,
            prefs: { ...DEFAULT_PREFS, email: false, whatsapp: false, slack: false, telegram: false, webhook: false }
        });

        expect(verdict.notify).toBe(false);
        expect(verdict.reason).toBe(SUPPRESSION.CHANNEL_DISABLED);
    });

    it('suppresses during quiet hours', () => {
        const verdict = shouldNotify({
            ...base,
            now: at('2026-08-15T20:00:00Z'),  // 00:00 Dubai
            prefs: { ...DEFAULT_PREFS, quiet_hours: { start: '22:00', end: '07:00', timezone: 'Asia/Dubai' } }
        });

        expect(verdict.notify).toBe(false);
        expect(verdict.reason).toBe(SUPPRESSION.QUIET_HOURS);
    });

    it('ignores quiet hours for a critical incident when configured to', () => {
        // Somebody has to be woken for a defaced homepage.
        const verdict = shouldNotify({
            ...base,
            now: at('2026-08-15T20:00:00Z'),
            prefs: {
                ...DEFAULT_PREFS,
                quiet_hours: { start: '22:00', end: '07:00', timezone: 'Asia/Dubai', override_critical: true }
            }
        });

        expect(verdict.notify).toBe(true);
    });

    it('still suppresses a critical incident inside a maintenance window', () => {
        // A window is an explicit statement that the operator is expecting change;
        // quiet hours only say they are asleep.
        const verdict = shouldNotify({
            ...base,
            windows: [{
                recurrence: 'once',
                starts_at: '2026-08-15T11:00:00Z',
                ends_at: '2026-08-15T13:00:00Z',
                is_active: true
            }],
            prefs: { ...DEFAULT_PREFS, quiet_hours: { override_critical: true, start: '00:00', end: '01:00' } }
        });

        expect(verdict.notify).toBe(false);
        expect(verdict.reason).toBe(SUPPRESSION.MAINTENANCE_WINDOW);
    });

    it('never suppresses a recovery notification', () => {
        // "It is fixed" is the one message nobody minds receiving, and withholding
        // it leaves an operator believing a site is still down.
        const verdict = shouldNotify({
            ...base,
            event: 'resolved',
            prefs: { ...DEFAULT_PREFS, min_severity: 'critical', quiet_hours: { start: '00:00', end: '23:59' } },
            incident: { ...openDefacement, severity: 'low', status: 'resolved' }
        });

        expect(verdict.notify).toBe(true);
    });

    it('does suppress a recovery inside a maintenance window', () => {
        const verdict = shouldNotify({
            ...base,
            event: 'resolved',
            windows: [{
                recurrence: 'once',
                starts_at: '2026-08-15T11:00:00Z',
                ends_at: '2026-08-15T13:00:00Z',
                is_active: true
            }]
        });
        expect(verdict.notify).toBe(false);
    });
});
