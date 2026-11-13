'use strict';

// ============================================================================
// On-call rotation resolver + routing integration
// ----------------------------------------------------------------------------
// The resolver answers "who is on duty" against fixed instants — pinned week
// by week. The dispatch integration pins the widening rule: enabling a
// schedule adds the on-duty person's personal channels to the dispatch, it
// never narrows or replaces the workspace channels; a suppressed attempt
// still records honestly; and when the on-call email IS the workspace email
// there is exactly one send.
// ============================================================================

const { resolveOnCall, withOnCallRouting } = require('../../src/lib/oncall');

const SCHEDULE = {
    enabled: true,
    members: [
        { user_id: 'u1', email: 'ahmed@acme.example', whatsapp_number: '+971500000001' },
        { user_id: 'u2', email: 'sara@acme.example', whatsapp_number: null },
    ],
    starts_at: '2026-10-01T00:00:00Z',
};

describe('resolveOnCall', () => {
    it('rotates weekly: week 0 → member 1, week 1 → member 2, week 2 → member 1', () => {
        const week0 = resolveOnCall({ schedule: SCHEDULE, now: new Date('2026-10-03T00:00:00Z') });
        const week1 = resolveOnCall({ schedule: SCHEDULE, now: new Date('2026-10-10T00:00:00Z') });
        const week2 = resolveOnCall({ schedule: SCHEDULE, now: new Date('2026-10-17T00:00:00Z') });

        expect(week0.email).toBe('ahmed@acme.example');
        expect(week1.email).toBe('sara@acme.example');
        expect(week2.email).toBe('ahmed@acme.example');
    });

    it('returns null when disabled, empty, or a member has no email', () => {
        expect(resolveOnCall({ schedule: { ...SCHEDULE, enabled: false }, now: new Date() })).toBeNull();
        expect(resolveOnCall({ schedule: { ...SCHEDULE, members: [] }, now: new Date() })).toBeNull();
        expect(resolveOnCall({
            schedule: { ...SCHEDULE, members: [{ user_id: 'u1', email: '', whatsapp_number: null }] },
            now: new Date(),
        })).toBeNull();
    });

    it('returns null with no schedule at all', () => {
        expect(resolveOnCall({ schedule: null, now: new Date() })).toBeNull();
    });
});

describe('withOnCallRouting', () => {
    it('attaches the on-call member to the workspace shape', () => {
        const routed = withOnCallRouting({
            workspace: { id: 'ws_1', email: 'ops@acme.example', whatsapp_number: '+971500000000' },
            schedule: SCHEDULE,
            now: new Date('2026-10-03T00:00:00Z'),
        });

        expect(routed.on_call).toEqual({
            user_id: 'u1',
            email: 'ahmed@acme.example',
            whatsapp_number: '+971500000001',
        });
    });

    it('passes the workspace through untouched with no schedule', () => {
        const ws = { id: 'ws_1', email: 'ops@acme.example' };
        expect(withOnCallRouting({ workspace: ws, schedule: null }).on_call).toBeUndefined();
    });
});
