const request = require('supertest');
const app = require('../../server'); // Ensure server.js doesn't call app.listen in test env
const { readStatus } = require('../../src/worker/heartbeat');

jest.mock('../../src/worker/heartbeat', () => ({
    readStatus: jest.fn(),
}));

describe('Health API Integration', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        readStatus.mockResolvedValue({ alive: true, ageMs: 1000, lastBeatAt: null, lastCycle: null });
    });

    it('GET /health returns 200 OK', async () => {
        const res = await request(app).get('/health');
        expect(res.status).toBe(200);
        expect(res.body).toHaveProperty('status', 'ok');
        expect(res.body).toHaveProperty('timestamp');
    });

    it('GET /health reports worker state', async () => {
        const res = await request(app).get('/health');
        expect(res.body.worker).toMatchObject({ alive: true });
    });

    it('GET /health stays 200 when the worker is dead', async () => {
        // The api container's healthcheck hits this route, and the worker
        // service declares depends_on: api: service_healthy. 503-ing here on
        // worker death would mark the API unhealthy and stop the worker from
        // ever being restarted — a deadlock caused by the monitoring itself.
        readStatus.mockResolvedValue({ alive: false, ageMs: 999999 });

        const res = await request(app).get('/health');
        expect(res.status).toBe(200);
        expect(res.body.worker.alive).toBe(false);
    });

    it('GET /health/worker returns 200 while the worker is beating', async () => {
        const res = await request(app).get('/health/worker');
        expect(res.status).toBe(200);
        expect(res.body).toHaveProperty('status', 'ok');
    });

    it('GET /health/worker returns 503 when the worker has gone quiet', async () => {
        // This is the URL an external uptime monitor watches. Without it, a dead
        // worker is invisible: the site loads and nothing gets checked.
        readStatus.mockResolvedValue({ alive: false, ageMs: 999999 });

        const res = await request(app).get('/health/worker');
        expect(res.status).toBe(503);
        expect(res.body).toHaveProperty('status', 'stale');
    });
});
