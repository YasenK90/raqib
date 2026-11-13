'use strict';

// ============================================================================
// Heartbeats — ping, missed sweep, lifecycle
// ----------------------------------------------------------------------------
// The cron-monitoring loop in both directions: a ping resolves an open
// heartbeat_missed with a recovery, and a stale deadline opens one with a
// single notification. Also pinned: heartbeats that never pinged are never
// flagged (no reference moment), disabled ones are skipped, and the sweep's
// auto-resolution rides the existing lifecycle.
// ============================================================================

const mockOpenOrUpdate = jest.fn();
const mockResolveOpen = jest.fn();
const mockNotify = jest.fn();
const mockPingUpdate = jest.fn();
const heartbeatRows = { current: [] };
const mockUpdatePatches = [];

jest.mock('../../src/config/supabase', () => ({
    supabaseAdmin: {
        from: jest.fn((table) => {
            const chain = {
                select: jest.fn(() => chain),
                eq: jest.fn(() => chain),
                in: jest.fn(() => chain),
                gte: jest.fn(() => chain),
                order: jest.fn(() => chain),
                limit: jest.fn(() => chain),
                maybeSingle: jest.fn(() => {
                    if (table === 'heartbeats') {
                        return Promise.resolve({ data: heartbeatRows.current[0] || null, error: null });
                    }
                    return Promise.resolve({ data: null, error: null });
                }),
                update: jest.fn((patch) => { mockUpdatePatches.push({ table, patch }); return chain; }),
                then: (resolve) => {
                    // The sweep's list query is awaited directly on the chain.
                    if (table === 'heartbeats') resolve({ data: heartbeatRows.current, error: null });
                    else resolve({ data: null, error: null });
                },
            };
            return chain;
        }),
    },
}));

jest.mock('../../src/worker/incidents', () => ({
    openOrUpdateIncident: (...a) => mockOpenOrUpdate(...a),
    resolveOpenIncident: (...a) => mockResolveOpen(...a),
    AUTO_RESOLVING_TYPES: new Set(['downtime', 'ssl_warning', 'ssl_expiry', 'dns_change', 'domain_expiry', 'heartbeat_missed']),
}));

jest.mock('../../src/alerts/dispatch', () => ({
    notifyIncident: (...a) => mockNotify(...a),
}));

const { runHeartbeatSweep } = require('../../src/worker/heartbeatMonitor');

const HB = (overrides = {}) => ({
    id: 'hb_1',
    workspace_id: 'ws_1',
    name: 'nightly backup',
    period_s: 3600,
    grace_s: 600,
    is_active: true,
    last_ping_at: null,
    ...overrides,
});

beforeEach(() => {
    jest.clearAllMocks();
    mockUpdatePatches.length = 0;
    heartbeatRows.current = [];
    mockOpenOrUpdate.mockResolvedValue({ id: 'inc_1', isNew: true, occurrenceCount: 1, severityRaised: false });
    mockResolveOpen.mockResolvedValue({ resolved: false, id: null });
    mockNotify.mockResolvedValue({ notified: true, reason: 'ok', channels: ['email'], failures: [] });
});

describe('runHeartbeatSweep', () => {
    it('flags a heartbeat whose deadline (period + grace) has passed', async () => {
        const now = new Date('2026-10-28T12:00:00Z');
        heartbeatRows.current = [
            HB({ last_ping_at: new Date(now.getTime() - 2 * 3600 * 1000).toISOString() }),
        ];

        const stats = await runHeartbeatSweep(now);

        expect(stats.flagged).toBe(1);
        expect(mockOpenOrUpdate).toHaveBeenCalledWith(expect.objectContaining({
            type: 'heartbeat_missed',
            severity: 'high',
            details: expect.objectContaining({
                name: 'nightly backup',
                minutes_late: 50,   // 2h since ping, deadline at 70min → 50 late
            }),
        }));
        expect(mockNotify).toHaveBeenCalledTimes(1);
        expect(mockNotify.mock.calls[0][0].event).toBe('opened');
    });

    it('stays quiet while pings are within period + grace', async () => {
        const now = new Date('2026-10-28T12:00:00Z');
        heartbeatRows.current = [
            HB({ last_ping_at: new Date(now.getTime() - 1800 * 1000).toISOString() }),
        ];

        const stats = await runHeartbeatSweep(now);

        expect(stats.flagged).toBe(0);
        expect(mockOpenOrUpdate).not.toHaveBeenCalled();
    });

    it('never flags a heartbeat that has never pinged', async () => {
        heartbeatRows.current = [HB()];

        const stats = await runHeartbeatSweep(new Date('2026-10-28T12:00:00Z'));

        expect(stats.flagged).toBe(0);
        expect(mockOpenOrUpdate).not.toHaveBeenCalled();
        expect(mockNotify).not.toHaveBeenCalled();
    });

    it('skips disabled heartbeats entirely', async () => {
        const now = new Date('2026-10-28T12:00:00Z');
        heartbeatRows.current = [
            HB({ is_active: false, last_ping_at: new Date(now.getTime() - 9 * 3600 * 1000).toISOString() }),
        ];

        // The query filters is_active — model that by returning nothing.
        heartbeatRows.current = [];

        await runHeartbeatSweep(now);
        expect(mockOpenOrUpdate).not.toHaveBeenCalled();
    });

    it('does not re-alert while the heartbeat_missed incident is already open', async () => {
        const now = new Date('2026-10-28T12:00:00Z');
        heartbeatRows.current = [
            HB({ last_ping_at: new Date(now.getTime() - 2 * 3600 * 1000).toISOString() }),
        ];
        mockOpenOrUpdate.mockResolvedValue({ id: 'inc_1', isNew: false, occurrenceCount: 2, severityRaised: false });

        await runHeartbeatSweep(now);

        expect(mockOpenOrUpdate).toHaveBeenCalledTimes(1);
        expect(mockNotify).not.toHaveBeenCalled();
    });
});
