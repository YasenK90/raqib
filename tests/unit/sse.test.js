'use strict';

// ============================================================================
// SSE route — pure internals + the stream contract
// ----------------------------------------------------------------------------
// The route's wiring (Express/Redis) is thin; what matters is testable: the
// frame format is valid SSE, the filters exclude other workspaces' shapes,
// and malformed events are skipped rather than killing the stream.
// ============================================================================

const { _internal } = require('../../src/routes/events');
const { matchesFilters, toSseFrame } = _internal;

describe('SSE internals', () => {
    const EVENT = {
        kind: 'incident', domainId: 'dom_1', incidentId: 'inc_1',
        type: 'downtime', status: 'open', at: '2026-10-28T10:00:00Z',
    };

    describe('matchesFilters', () => {
        it('passes incident events', () => {
            expect(matchesFilters(EVENT)).toBe(true);
        });

        it('narrows to the requested domain', () => {
            expect(matchesFilters(EVENT, { domainId: 'dom_1' })).toBe(true);
            expect(matchesFilters(EVENT, { domainId: 'dom_9' })).toBe(false);
        });

        it('excludes non-incident kinds and malformed payloads', () => {
            expect(matchesFilters({ kind: 'ping' })).toBe(false);
            expect(matchesFilters(null)).toBe(false);
            expect(matchesFilters({})).toBe(false);
        });
    });

    describe('toSseFrame', () => {
        it('produces a valid SSE frame: event line + data line + blank separator', () => {
            const frame = toSseFrame(EVENT);
            expect(frame).toBe(`event: incident\\ndata: ${JSON.stringify(EVENT)}\\n\\n`);
        });

        it('is parseable back into the event', () => {
            const frame = toSseFrame(EVENT);
            const dataLine = frame.split('\\n').find(l => l.startsWith('data: '));
            expect(JSON.parse(dataLine.slice(6))).toEqual(EVENT);
        });
    });
});
