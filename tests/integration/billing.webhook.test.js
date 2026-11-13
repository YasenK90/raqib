'use strict';

// ============================================================================
// Tap webhook signature verification
// ----------------------------------------------------------------------------
// The signature gate decides who can mint a plan upgrade, so it is pinned:
// the documented hashstring scheme (HMAC over ordered payload fields) is
// accepted, a wrong signature is 401, and production without any verification
// key fails closed instead of trusting whatever arrives.
// ============================================================================

const crypto = require('crypto');

const request = require('supertest');

jest.mock('../../src/config/supabase', () => ({
    supabaseAdmin: {
        from: jest.fn(() => {
            const chain = {
                select: jest.fn(() => chain),
                eq: jest.fn(() => chain),
                limit: jest.fn(() => chain),
                maybeSingle: jest.fn(() => Promise.resolve({ data: null, error: null })),
                update: jest.fn(() => chain),
                then: (resolve) => resolve({ data: null, error: null }),
            };
            return chain;
        }),
    },
}));

const mockAxiosGet = jest.fn();
jest.mock('axios', () => ({ post: jest.fn(), get: (...a) => mockAxiosGet(...a) }));

const app = require('../../server');

const CHARGE = {
    id: 'chg_123',
    amount: 49,
    currency: 'USD',
    status: 'CAPTURED',
    reference: { gateway: 'gwref', payment: 'payref', order: 'ws_1::professional::monthly' },
    transaction: { created: '2026-10-28T10:00:00Z' },
};

function hashstringFor(charge, key) {
    const toBeHashed = `x_id${charge.id}x_amount${charge.amount.toFixed(2)}x_currency${charge.currency}` +
        `x_gateway_reference${charge.reference.gateway}x_payment_reference${charge.reference.payment}` +
        `x_status${charge.status}x_created${charge.transaction.created}`;
    return crypto.createHmac('sha256', key).update(toBeHashed).digest('hex');
}

const OLD_ENV = { ...process.env };

beforeEach(() => {
    process.env.TAP_SECRET_KEY = 'sk_test_abcdef';
    delete process.env.TAP_WEBHOOK_SECRET;
    delete process.env.NODE_ENV;
    // The authoritative backstop: after the signature gate, the handler
    // re-verifies the charge against Tap's API.
    mockAxiosGet.mockResolvedValue({ data: { ...CHARGE } });
});

afterEach(() => { process.env = { ...OLD_ENV }; });

describe('POST /api/billing/webhook — signature gate', () => {
    it('accepts a webhook signed with the documented hashstring scheme and re-verifies via API', async () => {
        const res = await request(app)
            .post('/api/billing/webhook')
            .set('content-type', 'application/json')
            .set('hashstring', hashstringFor(CHARGE, 'sk_test_abcdef'))
            .send(CHARGE);

        // Signature passed the gate; the authoritative API re-verification ran
        // (charge endpoint hit with the id), then the flow stopped on the
        // un-provisioned workspace in the mock — never on the signature.
        expect(res.status).not.toBe(401);
        expect(mockAxiosGet).toHaveBeenCalledWith(
            expect.stringContaining('/charges/chg_123'),
            expect.objectContaining({ timeout: 10000 })
        );
    });

    it('accepts an annual-cycle webhook (3-part reference)', async () => {
        const annual = {
            ...CHARGE,
            amount: 490,
            reference: { gateway: 'gwref', payment: 'payref', order: 'ws_1::professional::annual' },
        };
        const res = await request(app)
            .post('/api/billing/webhook')
            .set('content-type', 'application/json')
            .set('hashstring', hashstringFor(annual, 'sk_test_abcdef'))
            .send(annual);

        expect(res.status).not.toBe(401);
    });

    it('rejects a wrong signature with 401', async () => {
        const res = await request(app)
            .post('/api/billing/webhook')
            .set('content-type', 'application/json')
            .set('hashstring', crypto.createHmac('sha256', 'wrong-key').update('x').digest('hex'))
            .send(CHARGE);

        expect(res.status).toBe(401);
        expect(res.body.error).toBe('Invalid webhook signature');
    });

    it('rejects an unsigned webhook when a verification key exists', async () => {
        const res = await request(app)
            .post('/api/billing/webhook')
            .set('content-type', 'application/json')
            .send(CHARGE);

        expect(res.status).toBe(401);
    });

    it('fails closed in production without any verification key', async () => {
        delete process.env.TAP_SECRET_KEY;
        process.env.NODE_ENV = 'production';

        const res = await request(app)
            .post('/api/billing/webhook')
            .set('content-type', 'application/json')
            .send(CHARGE);

        expect(res.status).toBe(503);
        expect(res.body.error).toBe('Webhook verification not configured');
    });
});
