'use strict';

// ============================================================================
// One-click unsubscribe links — stateless HMAC signing
// ----------------------------------------------------------------------------
// Every subscriber email must carry a working unsubscribe link. The raw
// unsubscribe token cannot be rebuilt at send time (it is sha256-hashed at
// rest like every other credential), so links instead carry the subscriber's
// id plus an HMAC of that id under a server-side secret:
//
//   /status/<slug>/unsubscribe?sid=<id>&sig=<hex>
//
// Verification is stateless — no lookup of a raw token, no new storage — and
// the credential is low-value by construction: it can only unsubscribe, never
// read anything. The key comes from UNSUBSCRIBE_LINK_SECRET, falling back to
// the service-role key (both already env-configured) so deployments work out
// of the box; when neither exists the link builder returns null and emails
// simply omit the footer.
// ============================================================================

const crypto = require('crypto');

function hmacKey() {
    return process.env.UNSUBSCRIBE_LINK_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY || null;
}

/**
 * @param {string} subscriberId
 * @returns {string|null} hex signature, or null when no key is configured
 */
function signUnsubscribe(subscriberId) {
    const key = hmacKey();
    if (!key) return null;
    return crypto.createHmac('sha256', key).update(`unsubscribe:${subscriberId}`).digest('hex');
}

/**
 * @param {string} subscriberId
 * @param {string} sig
 * @returns {boolean}
 */
function verifyUnsubscribe(subscriberId, sig) {
    const expected = signUnsubscribe(subscriberId);
    if (!expected || typeof sig !== 'string' || sig.length !== expected.length) return false;
    return crypto.timingSafeEqual(Buffer.from(expected, 'hex'), Buffer.from(sig, 'hex'));
}

module.exports = { signUnsubscribe, verifyUnsubscribe };
