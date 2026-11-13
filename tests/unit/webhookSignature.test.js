'use strict';

// ============================================================================
// Outbound webhook signing
// ----------------------------------------------------------------------------
// The envelope POST is a workspace-data payload to a customer-controlled URL —
// the receiver must be able to authenticate it. Scheme: `X-Sentinel-Signature:
// t=<unix-ts>,v1=<hex>` with v1 = HMAC-SHA256(secret, "<t>.<rawBody>") —
// Sentry's scheme plus a timestamp window (Better Stack ships unsigned
// webhooks entirely). Pinned here: the shape, the keying, tamper rejection,
// the replay window, and the unsigned-when-no-secret behavior.
// ============================================================================

const crypto = require('crypto');
const { signatureHeader, buildEnvelope } = require('../../src/alerts/webhook');

function verify(secret, rawBody, header, { maxAgeSec = 300, nowSec = Math.floor(Date.now() / 1000) } = {}) {
    const match = /^t=(\d+),v1=([a-f0-9]{64})$/.exec(header || '');
    if (!match) return false;
    const [, t, v1] = match;
    if (Math.abs(nowSec - parseInt(t, 10)) > maxAgeSec) return false;
    const expected = crypto.createHmac('sha256', secret).update(`${t}.${rawBody}`).digest('hex');
    return crypto.timingSafeEqual(Buffer.from(expected, 'hex'), Buffer.from(v1, 'hex'));
}

const SECRET = 'a'.repeat(64);
const ENVELOPE_ARGS = {
    event: 'opened',
    domain: { domainId: 'dom_1', url: 'https://acme.example/' },
    incident: { id: 'inc_1', type: 'downtime', severity: 'high', status: 'open', details: {} },
    workspace: { id: 'ws_1', name: 'Acme', locale: 'en' },
};

describe('signatureHeader', () => {
    it('produces t=<unix-ts>,v1=<hmac-of-ts-and-body> that verifies', () => {
        const rawBody = JSON.stringify(buildEnvelope(ENVELOPE_ARGS));
        const header = signatureHeader(SECRET, rawBody);

        expect(header).toMatch(/^t=\d{10},v1=[a-f0-9]{64}$/);
        expect(verify(SECRET, rawBody, header)).toBe(true);
    });

    it('keys the HMAC on the workspace secret: a different secret fails', () => {
        const rawBody = '{"x":1}';
        const header = signatureHeader(SECRET, rawBody);

        expect(verify('b'.repeat(64), rawBody, header)).toBe(false);
    });

    it('binds the signature to the exact raw body bytes', () => {
        const header = signatureHeader(SECRET, '{"x":1}');

        // Re-serialized spacing differs — the signature must not survive it.
        expect(verify(SECRET, '{"x": 1}', header)).toBe(false);
    });

    it('a tampered payload or signature fails verification', () => {
        const rawBody = '{"x":1}';
        const header = signatureHeader(SECRET, rawBody);

        expect(verify(SECRET, '{"x":2}', header)).toBe(false);
        const [, sig] = /^t=(\d+),v1=([a-f0-9]{64})$/.exec(header);
        const forged = `t=${/^t=(\d+)/.exec(header)[1]},v1=${'0'.repeat(64)}`;
        expect(verify(SECRET, rawBody, forged)).toBe(false);
        expect(verify(SECRET, rawBody, header + 'x')).toBe(false);
    });

    it('rejects timestamps outside the 5-minute replay window', () => {
        const rawBody = '{"x":1}';
        const header = signatureHeader(SECRET, rawBody);
        const now = Math.floor(Date.now() / 1000);

        expect(verify(SECRET, rawBody, header, { nowSec: now + 301 })).toBe(false);
        expect(verify(SECRET, rawBody, header, { nowSec: now + 299 })).toBe(true);
        expect(verify(SECRET, rawBody, header, { nowSec: now - 301 })).toBe(false);
    });

    it('unsigned when no secret is configured (header null, receiver skips)', () => {
        expect(signatureHeader(null, '{"x":1}')).toBeNull();
        expect(signatureHeader(undefined, '{"x":1}')).toBeNull();
        expect(signatureHeader('', '{"x":1}')).toBeNull();
    });
});
