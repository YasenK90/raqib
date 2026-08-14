'use strict';

/**
 * Worker heartbeat tests.
 *
 * The regression these guard against is not a crash — it is silence. The worker
 * healthcheck used to be `pgrep -f processor.js`, which passes for a process
 * wedged on a hung Puppeteer page, so monitoring could stop while every
 * indicator stayed green.
 */

// Read at module load, so it must be set before the require below. Keeps the
// "never becomes ready" case from spending the real 2s default.
process.env.WORKER_HEARTBEAT_READY_TIMEOUT_MS = '150';

const redis = require('../../src/config/redis');
const {
    beat,
    recordCycle,
    readStatus,
    HEARTBEAT_KEY,
    CYCLE_KEY,
    STALE_AFTER_MS,
} = require('../../src/worker/heartbeat');

jest.mock('../../src/config/redis', () => {
    const { EventEmitter } = require('events');
    const client = new EventEmitter();
    client.status = 'ready';
    client.set = jest.fn();
    client.get = jest.fn();
    client.ping = jest.fn();
    return client;
});

beforeEach(() => {
    jest.clearAllMocks();
    redis.status = 'ready';
});

describe('beat', () => {
    it('writes a timestamp under a TTL so a dead worker expires on its own', async () => {
        redis.set.mockResolvedValue('OK');

        await expect(beat()).resolves.toBe(true);

        expect(redis.set).toHaveBeenCalledWith(
            HEARTBEAT_KEY,
            expect.stringMatching(/^\d+$/),
            'EX',
            expect.any(Number)
        );
        // TTL must exceed the write interval, or the key expires between beats
        // and a perfectly healthy worker reports dead.
        const ttl = redis.set.mock.calls[0][3];
        expect(ttl * 1000).toBeGreaterThan(STALE_AFTER_MS / 2);
    });

    it('never throws when Redis is down', async () => {
        // Monitoring must not be able to kill the thing it monitors.
        redis.set.mockRejectedValue(new Error('ECONNREFUSED'));
        await expect(beat()).resolves.toBe(false);
    });
});

describe('recordCycle', () => {
    it('stores cycle counts so a beating-but-useless worker is detectable', async () => {
        redis.set.mockResolvedValue('OK');

        await recordCycle({ total: 12, due: 3, enqueued: 3 });

        const [key, payload] = redis.set.mock.calls[0];
        expect(key).toBe(CYCLE_KEY);
        expect(JSON.parse(payload)).toMatchObject({ total: 12, due: 3, enqueued: 3, ok: true });
    });

    it('marks a failed cycle', async () => {
        redis.set.mockResolvedValue('OK');
        await recordCycle({ ok: false });
        expect(JSON.parse(redis.set.mock.calls[0][1])).toMatchObject({ ok: false });
    });

    it('swallows Redis failures', async () => {
        redis.set.mockRejectedValue(new Error('down'));
        await expect(recordCycle({ total: 1 })).resolves.toBeUndefined();
    });
});

describe('readStatus', () => {
    it('reports alive for a recent beat', async () => {
        redis.get.mockImplementation((key) =>
            Promise.resolve(key === HEARTBEAT_KEY ? String(Date.now()) : null)
        );

        const s = await readStatus();
        expect(s.alive).toBe(true);
        expect(s.ageMs).toBeLessThan(STALE_AFTER_MS);
        expect(s.lastBeatAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    });

    it('reports not alive for a stale beat', async () => {
        const old = Date.now() - (STALE_AFTER_MS + 5000);
        redis.get.mockImplementation((key) =>
            Promise.resolve(key === HEARTBEAT_KEY ? String(old) : null)
        );

        const s = await readStatus();
        expect(s.alive).toBe(false);
        expect(s.ageMs).toBeGreaterThan(STALE_AFTER_MS);
    });

    it('reports not alive when the key is absent', async () => {
        // Absence is the signal: the TTL expired, or the worker never started.
        redis.get.mockResolvedValue(null);

        const s = await readStatus();
        expect(s.alive).toBe(false);
        expect(s.lastBeatAt).toBeNull();
    });

    it('reports not alive when Redis itself is unreachable', async () => {
        redis.get.mockRejectedValue(new Error('ECONNREFUSED'));

        const s = await readStatus();
        expect(s.alive).toBe(false);
        expect(s.error).toBe('redis_unreachable');
    });

    it('waits for the connection instead of failing a cold read', async () => {
        // config/redis.js sets enableOfflineQueue:false, so a command issued
        // before the socket is ready rejects instantly. A one-shot process —
        // the worker container's healthcheck requires this module and reads
        // immediately — would otherwise always report the worker dead
        // regardless of its real state.
        redis.status = 'connecting';
        redis.get.mockImplementation((key) =>
            Promise.resolve(key === HEARTBEAT_KEY ? String(Date.now()) : null)
        );

        const pending = readStatus();
        redis.status = 'ready';
        redis.emit('ready');

        await expect(pending).resolves.toMatchObject({ alive: true });
    });

    it('gives up on a connection that never becomes ready', async () => {
        // Bounded, so the container healthcheck reports rather than being killed.
        redis.status = 'connecting';

        const s = await readStatus();
        expect(s.alive).toBe(false);
        expect(s.error).toBe('redis_unreachable');
        expect(redis.get).not.toHaveBeenCalled();
    });

    it('surfaces the last cycle', async () => {
        const cycle = { at: Date.now(), total: 5, due: 2, enqueued: 2, ok: true };
        redis.get.mockImplementation((key) =>
            Promise.resolve(
                key === HEARTBEAT_KEY ? String(Date.now()) : JSON.stringify(cycle)
            )
        );

        const s = await readStatus();
        expect(s.lastCycle).toMatchObject({ total: 5, enqueued: 2, ok: true });
        expect(s.lastCycle.at).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    });

    it('tolerates a corrupt cycle payload rather than failing the health check', async () => {
        redis.get.mockImplementation((key) =>
            Promise.resolve(key === HEARTBEAT_KEY ? String(Date.now()) : 'not json{')
        );

        const s = await readStatus();
        expect(s.alive).toBe(true);
        expect(s.lastCycle).toBeNull();
    });
});
