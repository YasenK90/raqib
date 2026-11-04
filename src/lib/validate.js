'use strict';

// ============================================================================
// Shared validation helpers — one UUID shape, one pagination clamp
// ----------------------------------------------------------------------------
// 13 route files previously carried their own UUID regex; pagination parsing
// had drifted (some routes clamped page offsets, others didn't — an unbounded
// page value is a mild resource-abuse surface).
// ============================================================================

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * @param {unknown} value
 * @returns {boolean}
 */
function isUUID(value) {
    return typeof value === 'string' && UUID_RE.test(value);
}

/**
 * Parse + clamp pagination from a request's query string.
 *
 * @param {Object} req
 * @param {{ defaultLimit?: number, maxLimit?: number, maxPage?: number }} [opts]
 * @returns {{ page: number, limit: number, offset: number }}
 */
/**
 * @param {{ query: Record<string, string | undefined> }} req
 * @param {{ defaultLimit?: number, maxLimit?: number, maxPage?: number }} [opts]
 * @returns {{ page: number, limit: number, offset: number }}
 */
function paginate(req, { defaultLimit = 50, maxLimit = 100, maxPage = 10000 } = {}) {
    const page = Math.max(1, Math.min(maxPage, parseInt(req.query.page ?? '', 10) || 1));
    const limit = Math.max(1, Math.min(maxLimit, parseInt(req.query.limit ?? '', 10) || defaultLimit));
    return { page, limit, offset: (page - 1) * limit };
}

module.exports = { isUUID, paginate, UUID_RE };
