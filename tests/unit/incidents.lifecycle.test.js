'use strict';

// Lifecycle behaviour, mocked at the Supabase boundary. What these pin down:
// a repeat detection must not create a row and must not notify; the unique-index
// race must be indistinguishable from a plain repeat; severity ratchets up only;
// and recovery closes uptime/SSL incidents but never defacement.

const mockFrom = jest.fn();

jest.mock('../../src/config/supabase', () => ({
    supabaseAdmin: { from: (...args) => mockFrom(...args) }
}));

const {
    openOrUpdateIncident,
    resolveOpenIncident,
    AUTO_RESOLVING_TYPES,
    higherSeverity
} = require('../../src/worker/incidents');

// ── Chainable query-builder stub ────────────────────────────────────────────
// Every filter method returns the builder; the terminal method resolves.

function builder(terminal) {
    const chain = {};
    for (const method of ['select', 'eq', 'neq', 'in', 'order', 'limit', 'update', 'insert']) {
        chain[method] = jest.fn(() => chain);
    }
    chain.maybeSingle = jest.fn(() => Promise.resolve(terminal.maybeSingle ?? { data: null, error: null }));
    chain.single = jest.fn(() => Promise.resolve(terminal.single ?? { data: null, error: null }));
    chain.then = (resolve) => resolve(terminal.resolved ?? { data: null, error: null });
    return chain;
}

const INCIDENT = {
    domainId: 'dom-1',
    workspaceId: 'ws-1',
    type: 'downtime',
    severity: 'high',
    details: { status_code: 500 }
};

describe('worker/incidents — openOrUpdateIncident', () => {
    beforeEach(() => mockFrom.mockReset());

    it('inserts and reports isNew when no incident is open', async () => {
        const lookup = builder({ maybeSingle: { data: null, error: null } });
        const insert = builder({ single: { data: { id: 'inc-1' }, error: null } });
        mockFrom.mockReturnValueOnce(lookup).mockReturnValueOnce(insert);

        const result = await openOrUpdateIncident(INCIDENT);

        expect(result).toEqual({ id: 'inc-1', isNew: true, occurrenceCount: 1 });
        expect(insert.insert).toHaveBeenCalledWith(expect.objectContaining({
            domain_id: 'dom-1',
            workspace_id: 'ws-1',
            type: 'downtime',
            severity: 'high',
            status: 'open'
        }));
    });

    it('updates the open incident instead of inserting a second row', async () => {
        const lookup = builder({
            maybeSingle: {
                data: {
                    id: 'inc-1', severity: 'high', status: 'open',
                    occurrence_count: 4, details: { status_code: 500 }
                },
                error: null
            }
        });
        const update = builder({ resolved: { data: null, error: null } });
        mockFrom.mockReturnValueOnce(lookup).mockReturnValueOnce(update);

        const result = await openOrUpdateIncident(INCIDENT);

        expect(result).toEqual({ id: 'inc-1', isNew: false, occurrenceCount: 5, severityRaised: false });
        expect(update.update).toHaveBeenCalledWith(expect.objectContaining({
            occurrence_count: 5,
            last_seen_at: expect.any(String)
        }));
        expect(update.insert).not.toHaveBeenCalled();
    });

    it('leaves an acknowledged incident acknowledged', async () => {
        // A known outage that is still down has not become news again.
        const lookup = builder({
            maybeSingle: {
                data: {
                    id: 'inc-1', severity: 'high', status: 'acknowledged',
                    occurrence_count: 1, details: {}
                },
                error: null
            }
        });
        const update = builder({ resolved: { data: null, error: null } });
        mockFrom.mockReturnValueOnce(lookup).mockReturnValueOnce(update);

        await openOrUpdateIncident(INCIDENT);

        const patch = update.update.mock.calls[0][0];
        expect(patch).not.toHaveProperty('status');
    });

    it('raises severity but never lowers it', async () => {
        const lookup = builder({
            maybeSingle: {
                data: { id: 'inc-1', severity: 'medium', status: 'open', occurrence_count: 1, details: {} },
                error: null
            }
        });
        const update = builder({ resolved: { data: null, error: null } });
        mockFrom.mockReturnValueOnce(lookup).mockReturnValueOnce(update);

        await openOrUpdateIncident({ ...INCIDENT, severity: 'critical' });

        expect(update.update.mock.calls[0][0].severity).toBe('critical');
    });

    it('does not lower severity when the new detection is milder', async () => {
        const lookup = builder({
            maybeSingle: {
                data: { id: 'inc-1', severity: 'critical', status: 'open', occurrence_count: 1, details: {} },
                error: null
            }
        });
        const update = builder({ resolved: { data: null, error: null } });
        mockFrom.mockReturnValueOnce(lookup).mockReturnValueOnce(update);

        await openOrUpdateIncident({ ...INCIDENT, severity: 'low' });

        expect(update.update.mock.calls[0][0].severity).toBe('critical');
    });

    it('treats a lost unique-index race as a repeat, not a new incident', async () => {
        // Two concurrent checks for one domain: the loser must not notify, or
        // the dedup work buys nothing under concurrency.
        const lookup = builder({ maybeSingle: { data: null, error: null } });
        const insert = builder({
            single: { data: null, error: { code: '23505', message: 'duplicate key' } }
        });
        const relookup = builder({
            maybeSingle: {
                data: { id: 'inc-other', severity: 'high', status: 'open', occurrence_count: 1, details: {} },
                error: null
            }
        });
        const update = builder({ resolved: { data: null, error: null } });
        mockFrom
            .mockReturnValueOnce(lookup)
            .mockReturnValueOnce(insert)
            .mockReturnValueOnce(relookup)
            .mockReturnValueOnce(update);

        const result = await openOrUpdateIncident(INCIDENT);

        expect(result.isNew).toBe(false);
        expect(result.id).toBe('inc-other');
    });

    it('records evidence_error in details when a screenshot could not be stored', async () => {
        const lookup = builder({ maybeSingle: { data: null, error: null } });
        const insert = builder({ single: { data: { id: 'inc-1' }, error: null } });
        mockFrom.mockReturnValueOnce(lookup).mockReturnValueOnce(insert);

        await openOrUpdateIncident({ ...INCIDENT, evidenceError: 'Bucket not found' });

        expect(insert.insert.mock.calls[0][0].details).toEqual(
            expect.objectContaining({ evidence_error: 'Bucket not found' })
        );
    });
});

describe('worker/incidents — resolveOpenIncident', () => {
    beforeEach(() => mockFrom.mockReset());

    it('resolves an open downtime incident with resolution=recovered', async () => {
        const lookup = builder({
            maybeSingle: { data: { id: 'inc-1', status: 'open' }, error: null }
        });
        const update = builder({ resolved: { data: null, error: null } });
        mockFrom.mockReturnValueOnce(lookup).mockReturnValueOnce(update);

        const result = await resolveOpenIncident({ domainId: 'dom-1', type: 'downtime' });

        expect(result).toEqual({ resolved: true, id: 'inc-1' });
        expect(update.update).toHaveBeenCalledWith(expect.objectContaining({
            status: 'resolved',
            resolution: 'recovered',
            resolved_at: expect.any(String)
        }));
    });

    it('reports nothing resolved when no incident was open', async () => {
        mockFrom.mockReturnValueOnce(builder({ maybeSingle: { data: null, error: null } }));

        const result = await resolveOpenIncident({ domainId: 'dom-1', type: 'downtime' });

        expect(result).toEqual({ resolved: false, id: null });
    });

    it('refuses to auto-resolve defacement', async () => {
        // A defaced page keeps failing the hash comparison, so a passing check
        // can only happen after somebody already reset the baseline. Auto-resolve
        // would be a no-op dressed up as automation.
        const result = await resolveOpenIncident({ domainId: 'dom-1', type: 'defacement' });

        expect(result).toEqual({ resolved: false, id: null });
        expect(mockFrom).not.toHaveBeenCalled();
    });

    it('accepts an explicit resolution for defacement when a person drove it', async () => {
        const lookup = builder({
            maybeSingle: { data: { id: 'inc-1', status: 'open' }, error: null }
        });
        const update = builder({ resolved: { data: null, error: null } });
        mockFrom.mockReturnValueOnce(lookup).mockReturnValueOnce(update);

        const result = await resolveOpenIncident({
            domainId: 'dom-1', type: 'defacement', resolution: 'accepted', force: true
        });

        expect(result.resolved).toBe(true);
        expect(update.update.mock.calls[0][0].resolution).toBe('accepted');
    });
});

describe('worker/incidents — helpers', () => {
    it('auto-resolves the observable types (uptime, SSL, DNS-revert, domain-expiry, heartbeat)', () => {
        expect([...AUTO_RESOLVING_TYPES].sort())
            .toEqual(['dns_change', 'domain_expiry', 'downtime', 'heartbeat_missed', 'ssl_expiry', 'ssl_warning']);
        // Defacement never auto-resolves: the flagged state keeps differing
        // from the baseline until a person settles it. dns_change DOES — a
        // nameserver reverting is observable, like an outage clearing.
        expect(AUTO_RESOLVING_TYPES.has('defacement')).toBe(false);
    });

    it('orders severity low < medium < high < critical', () => {
        expect(higherSeverity('low', 'medium')).toBe('medium');
        expect(higherSeverity('critical', 'high')).toBe('critical');
        expect(higherSeverity('high', 'high')).toBe('high');
        expect(higherSeverity(undefined, 'low')).toBe('low');
    });
});
