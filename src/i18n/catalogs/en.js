'use strict';

// Flat, dot-namespaced keys — NOT nested objects. Flat keys make the
// missing-key check a single lookup and keep this file greppable against
// call sites.
//
// This spec converts exactly one string (errors.groups.fetchFailed). The two
// others are here because the tests exercise interpolation and because they
// are the shape spec #2 will follow for the remaining 116.
module.exports = {
    'errors.groups.fetchFailed': 'Failed to fetch groups.',
    'errors.domains.limitReached': 'Domain limit reached ({limit}). Upgrade your plan.',
    'errors.generic.internal': 'Something went wrong. Please try again.',
};
