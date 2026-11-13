'use strict';

// ============================================================================
// Escalation sweep
// ----------------------------------------------------------------------------
// The sweep decides who gets paged again and how often — that decision is the
// whole feature, so it is pinned: only open incidents of the alert-worthy
// types, only below the level cap, email-only (the WhatsApp alert is a
// screenshot-first message a re-fire cannot honestly produce), and the level
// advances by claim-then-send: a conditional update holds the claim before any
// send, so overlapping sweeps cannot double-page one level. A suppressed
// attempt releases the claim and retries later; a "no channel configured"
// result consumes the level instead of retrying forever.
// ============================================================================

process.env.ESCALATION_AFTER_MINUTES = '30';
process.env.ESCALATION_MAX_LEVELS = '3';

const mockNotifyIncident = jest.fn();
const mockUpdatePatches = [];
// When the claim's conditional update loses the race, this flips to empty.
const mockClaimWins = { current: true };
let mockSelectResult = { data: [], error: null };

jest.mock('../../src/alerts/dispatch', () => ({
    notifyIncident: (...args) => mockNotifyIncident(...args),
    NO_CHANNEL_CONFIGURED: 'no_channel_configured'
}));

jest.mock('../../src/config/supabase', () => {
    const mockChain = {
        select: jest.fn(() => {
            // A select chained after update() is the claim read-back: empty
            // means another sweep holds the level.
            if (mockUpdatePatches.length > 0) {
                return Promise.resolve({
                    data: mockClaimWins.current ? [{ id: 'inc_1' }] : [],
                    error: null
                });
            }
            return mockChain;
        }),
        eq: jest.fn(() => {
            // After an update the chain is awaited either directly (release
            // path) or via select (claim path, two eqs) — support both.
            if (mockUpdatePatches.length > 0) {
                const postUpdate = {
                    then: (resolve) => resolve({ data: null, error: null }),
                    select: mockChain.select,
                    eq: () => postUpdate,
                };
                return postUpdate;
            }
            return mockChain;
        }),
        in: jest.fn(() => mockChain),
        lt: jest.fn(() => mockChain),
        or: jest.fn(() => mockChain),
        order: jest.fn(() => mockChain),
        limit: jest.fn(() => Promise.resolve(mockSelectResult)),
        update: jest.fn((patch) => { mockUpdatePatches.push(patch); return mockChain; })
    };
    return {
        supabaseAdmin: {
            from: jest.fn(() => mockChain)
        }
    };
});

const { runEscalationSweep, ESCALATION_TYPES } = require('../../src/worker/escalation');

const INCIDENT = (overrides = {}) => ({
    id: 'inc_1',
    workspace_id: 'ws_1',
    domain_id: 'dom_1',
    type: 'downtime',
    severity: 'high',
    details: { status_code: 503 },
    escalation_level: 0,
    domain: { url: 'https://acme.example/' },
    ...overrides
});

beforeEach(() => {
    jest.clearAllMocks();
    mockUpdatePatches.length = 0;
    mockClaimWins.current = true;
    mockSelectResult = { data: [], error: null };
    mockNotifyIncident.mockResolvedValue({ notified: true, reason: 'ok', channels: ['email'], failures: [] });
});

describe('runEscalationSweep', () => {
    it('re-notifies a due incident through the dispatcher, email only', async () => {
        mockSelectResult = { data: [INCIDENT()], error: null };

        const { escalated } = await runEscalationSweep(new Date('2026-10-27T10:00:00Z'));

        expect(escalated).toBe(1);
        expect(mockNotifyIncident).toHaveBeenCalledTimes(1);

        const args = mockNotifyIncident.mock.calls[0][0];
        expect(args.channels).toEqual(['email']);
        expect(args.incident.id).toBe('inc_1');
        expect(args.incident.details.escalation_level).toBe(1);
        expect(args.url).toBe('https://acme.example/');
        // The claim preceded the send and carries the new level.
        expect(mockUpdatePatches[0]).toEqual(
            expect.objectContaining({ escalation_level: 1, last_escalated_at: '2026-10-27T10:00:00.000Z' })
        );
    });

    it('releases the claim when the re-fire was suppressed', async () => {
        mockSelectResult = { data: [INCIDENT()], error: null };
        mockNotifyIncident.mockResolvedValue({ notified: false, reason: 'maintenance_window', channels: [], failures: [] });

        const { escalated } = await runEscalationSweep(new Date('2026-10-27T10:00:00Z'));

        expect(escalated).toBe(0);
        // First patch: the claim. Second: the release back to the old level.
        expect(mockUpdatePatches).toHaveLength(2);
        expect(mockUpdatePatches[1]).toEqual(
            expect.objectContaining({ escalation_level: 0, last_escalated_at: null })
        );
    });

    it('consumes the level when no channel is configured — never retries forever', async () => {
        mockSelectResult = { data: [INCIDENT()], error: null };
        mockNotifyIncident.mockResolvedValue({ notified: false, reason: 'no_channel_configured', channels: [], failures: [] });

        const { escalated } = await runEscalationSweep(new Date('2026-10-27T10:00:00Z'));

        expect(escalated).toBe(1);
        expect(mockUpdatePatches).toHaveLength(1); // claim stands, no release
    });

    it('skips the send entirely when another sweep holds the claim', async () => {
        mockSelectResult = { data: [INCIDENT()], error: null };
        mockClaimWins.current = false;

        const { escalated } = await runEscalationSweep(new Date('2026-10-27T10:00:00Z'));

        expect(escalated).toBe(0);
        expect(mockNotifyIncident).not.toHaveBeenCalled();
    });

    it('escalates only the alert-worthy types', () => {
        // ssl_warning is a medium-severity heads-up; paging an operator
        // repeatedly about a certificate 13 days out is noise.
        expect(ESCALATION_TYPES).toEqual([
            'downtime', 'defacement', 'ssl_expiry', 'dns_change', 'domain_expiry', 'whois_change', 'vulnerable_stack'
        ]);
        expect(ESCALATION_TYPES).not.toContain('ssl_warning');
    });

    it('does nothing when no candidates are due', async () => {
        mockSelectResult = { data: [], error: null };

        const { escalated, candidates } = await runEscalationSweep(new Date('2026-10-27T10:00:00Z'));

        expect(candidates).toBe(0);
        expect(escalated).toBe(0);
        expect(mockNotifyIncident).not.toHaveBeenCalled();
    });
});
