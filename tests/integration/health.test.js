const request = require('supertest');
const app = require('../../server'); // Ensure server.js doesn't call app.listen in test env

describe('Health API Integration', () => {
    it('GET /health returns 200 OK', async () => {
        const res = await request(app).get('/health');
        expect(res.status).toBe(200);
        expect(res.body).toHaveProperty('status', 'ok');
        expect(res.body).toHaveProperty('timestamp');
    });
});
