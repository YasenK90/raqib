'use strict';

// ============================================================================
// Workspace event bus
// ----------------------------------------------------------------------------
// publishWorkspaceEvent is fire-and-forget by contract, which is exactly why
// it needs a pin: when config/redis exports the ioredis INSTANCE directly and
// the bus destructured it (const { redis } = require(...)), `redis` was
// undefined and every publish died silently in the catch — SSE dashboards
// never received an event, and nothing failed. The config/redis mock here is
// shaped like the REAL module (a bare client), so a repeat of that
// destructure fails this test.
// ============================================================================

const mockPublish = jest.fn().mockResolvedValue(1);
const messageHandlers = [];
const instances = [];

jest.mock('../../src/config/redis', () => {
    // Same shape as the real module: the client itself, not { redis }.
    return { publish: (...a) => mockPublish(...a) };
});

jest.mock('ioredis', () => {
    return class FakeSubscriber {
        constructor() {
            instances.push(this);
        }
        on(event, fn) { if (event === 'message') messageHandlers.push(fn); }
        subscribe() { return Promise.resolve(); }
        unsubscribe() { return Promise.resolve(); }
        connect() { return Promise.resolve(); }
    };
});

jest.mock('../../src/config/logger', () => ({
    logger: { child: () => ({ warn: jest.fn(), error: jest.fn(), info: jest.fn() }) },
}));

describe('publishWorkspaceEvent', () => {
    let bus;
    beforeEach(() => {
        jest.resetModules();
        jest.clearAllMocks();
        messageHandlers.length = 0;
        instances.length = 0;
        bus = require('../../src/lib/eventBus');
    });

    it('publishes JSON to the workspace channel on the shared instance', () => {
        bus.publishWorkspaceEvent('ws_1', { type: 'incident.opened', id: 'inc_1' });

        expect(mockPublish).toHaveBeenCalledTimes(1);
        const [channel, payload] = mockPublish.mock.calls[0];
        expect(channel).toBe('sentinel:events:ws_ws_1');
        expect(JSON.parse(payload)).toEqual({ type: 'incident.opened', id: 'inc_1' });
    });

    it('never throws — a publish failure is a warning, not an error', () => {
        mockPublish.mockRejectedValue(new Error('redis down'));

        expect(() => bus.publishWorkspaceEvent('ws_1', { type: 'x' })).not.toThrow();
    });

    it('channels are namespaced per workspace', () => {
        expect(bus.channelFor('ws_1')).toBe('sentinel:events:ws_ws_1');
        expect(bus.channelFor('ws_2')).toBe('sentinel:events:ws_ws_2');
    });
});

describe('subscribeWorkspaceEvents', () => {
    let bus;
    beforeEach(() => {
        jest.resetModules();
        jest.clearAllMocks();
        messageHandlers.length = 0;
        instances.length = 0;
        bus = require('../../src/lib/eventBus');
    });

    it('delivers a published event to the subscriber callback, until unsubscribed', async () => {
        const events = [];
        const unsubscribe = bus.subscribeWorkspaceEvents('ws_1', (e) => events.push(e));

        // One dedicated subscriber connection, one message listener.
        expect(instances).toHaveLength(1);
        expect(messageHandlers).toHaveLength(1);

        messageHandlers[0]('sentinel:events:ws_ws_1', JSON.stringify({ type: 'incident.opened' }));
        expect(events).toEqual([{ type: 'incident.opened' }]);

        unsubscribe();
        messageHandlers[0]('sentinel:events:ws_ws_1', JSON.stringify({ type: 'second' }));
        expect(events).toEqual([{ type: 'incident.opened' }]);
    });

    it('drops malformed payloads instead of throwing into the handler loop', async () => {
        const events = [];
        bus.subscribeWorkspaceEvents('ws_1', (e) => events.push(e));

        expect(() => messageHandlers[0]('sentinel:events:ws_ws_1', 'not json{')).not.toThrow();
        expect(events).toEqual([]);
    });

    it('a handler that throws does not starve the other subscribers', async () => {
        const seen = [];
        bus.subscribeWorkspaceEvents('ws_1', () => { throw new Error('bad handler'); });
        bus.subscribeWorkspaceEvents('ws_1', (e) => seen.push(e));

        messageHandlers[0]('sentinel:events:ws_ws_1', JSON.stringify({ type: 't' }));
        expect(seen).toEqual([{ type: 't' }]);
    });
});
