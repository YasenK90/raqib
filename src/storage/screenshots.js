'use strict';

// ============================================================================
// Screenshot storage
// ----------------------------------------------------------------------------
// The single place that knows bucket names, object-path layout, and the rule
// that signed URLs are generated when a record is read rather than stored.
//
// It exists because the previous arrangement was wrong in three ways at once and
// none of them raised: every call site uploaded to a bucket named `screenshots`
// that nothing provisioned, `getPublicUrl` was called on private buckets so the
// resulting URL would have 400'd anyway, and the failures were swallowed by a
// bare `catch {}`. Centralising it means there is one place to get right.
//
// Two buckets rather than one with path prefixes, because retention differs by
// kind: incident screenshots age out, baselines must never be swept. Separating
// them at the bucket makes that invariant structural rather than a path-prefix
// string match a later refactor can get wrong.
// ============================================================================

const { supabaseAdmin } = require('../config/supabase');
const { logger } = require('../config/logger');

const log = logger.child({ component: 'storage' });

const BUCKETS = Object.freeze({
    BASELINES: 'baselines',
    INCIDENTS: 'incidents'
});

// One hour: long enough to cover a page session including an image opened in a
// new tab, short enough that a URL pasted into a chat stops working.
const SIGNED_URL_TTL = 3600;

const FILE_SIZE_LIMIT = 5 * 1024 * 1024;
const ALLOWED_MIME_TYPES = ['image/png', 'image/jpeg'];

// ── Path layout ─────────────────────────────────────────────────────────────
// `{workspaceId}/{domainId}/{timestamp}.png`. The bucket name is deliberately
// absent: the old paths embedded it (`incidents/{ws}/…` inside bucket
// `screenshots`), which would now yield `incidents/incidents/…`.

function objectPath(workspaceId, domainId, timestamp = Date.now()) {
    return `${workspaceId}/${domainId}/${timestamp}.png`;
}

const incidentPath = objectPath;
const baselinePath = objectPath;

// ── Upload ──────────────────────────────────────────────────────────────────

/**
 * Upload a screenshot. Never throws and never rejects: a failed upload must
 * degrade the evidence, not lose the incident it belongs to. Failures are logged
 * at error level and reported in the return value so callers can record
 * `details.evidence_error` and let the UI say the screenshot is unavailable
 * rather than rendering blank space.
 *
 * @param {string} bucket   — one of BUCKETS
 * @param {string} path     — object path from incidentPath()/baselinePath()
 * @param {Buffer} buffer   — PNG bytes
 * @param {Object} [options]
 * @param {boolean} [options.upsert=false]
 * @returns {Promise<{ok: boolean, path: string|null, error?: string}>}
 */
async function uploadScreenshot(bucket, path, buffer, options = {}) {
    try {
        const { error } = await supabaseAdmin
            .storage
            .from(bucket)
            .upload(path, buffer, {
                contentType: 'image/png',
                upsert: options.upsert === true
            });

        if (error) {
            log.error({ bucket, path, err: error }, 'Screenshot upload failed');
            return { ok: false, path: null, error: error.message || String(error) };
        }

        return { ok: true, path };
    } catch (err) {
        log.error({ bucket, path, err }, 'Screenshot upload threw');
        return { ok: false, path: null, error: err.message || String(err) };
    }
}

// ── Signing ─────────────────────────────────────────────────────────────────

/**
 * Sign a single stored path for reading. Returns null rather than throwing, so a
 * missing or expired object renders as "no screenshot" instead of failing the
 * whole response.
 */
async function signPath(bucket, path) {
    if (!path) return null;

    try {
        const { data, error } = await supabaseAdmin
            .storage
            .from(bucket)
            .createSignedUrl(path, SIGNED_URL_TTL);

        if (error || !data?.signedUrl) {
            log.warn({ bucket, path, err: error }, 'Failed to sign screenshot path');
            return null;
        }

        return data.signedUrl;
    } catch (err) {
        log.warn({ bucket, path, err }, 'Signing screenshot path threw');
        return null;
    }
}

/**
 * Sign a list of paths in one batched call, so a 25-row incident page costs one
 * round-trip rather than 25. Nulls and duplicates are dropped before the call.
 *
 * @returns {Promise<Object<string, string>>} path → signed URL, missing entries omitted
 */
async function signPaths(bucket, paths) {
    const unique = [...new Set((paths || []).filter(Boolean))];
    if (unique.length === 0) return {};

    try {
        const { data, error } = await supabaseAdmin
            .storage
            .from(bucket)
            .createSignedUrls(unique, SIGNED_URL_TTL);

        if (error || !Array.isArray(data)) {
            log.warn({ bucket, count: unique.length, err: error }, 'Batch signing failed');
            return {};
        }

        const map = {};
        for (const entry of data) {
            if (entry?.path && entry?.signedUrl) map[entry.path] = entry.signedUrl;
        }
        return map;
    } catch (err) {
        log.warn({ bucket, count: unique.length, err }, 'Batch signing threw');
        return {};
    }
}

// ── Provisioning ────────────────────────────────────────────────────────────

/**
 * Create both buckets if they are missing. Idempotent, and safe to call at
 * startup.
 *
 * This lives here rather than in a SQL migration because `storage.buckets` has
 * no stable shape to write against — `public`, `file_size_limit` and
 * `allowed_mime_types` are added by the storage service's own migrations, so an
 * INSERT naming them fails on a stack running an older storage version or none
 * at all. The Storage API is version-independent.
 *
 * Never throws: a storage problem should be loud, not fatal to uptime checking.
 */
async function ensureBuckets() {
    const errors = [];
    const created = [];
    const existing = [];

    let names = [];
    try {
        const { data, error } = await supabaseAdmin.storage.listBuckets();
        if (error) {
            const message = error.message || String(error);
            log.error({ err: error }, 'Could not list storage buckets');
            return { ok: false, created, existing, errors: [message] };
        }
        names = (data || []).map(b => b.name);
    } catch (err) {
        const message = err.message || String(err);
        log.error({ err }, 'Listing storage buckets threw');
        return { ok: false, created, existing, errors: [message] };
    }

    for (const bucket of [BUCKETS.BASELINES, BUCKETS.INCIDENTS]) {
        if (names.includes(bucket)) {
            existing.push(bucket);
            continue;
        }

        try {
            const { error } = await supabaseAdmin.storage.createBucket(bucket, {
                public: false,
                fileSizeLimit: FILE_SIZE_LIMIT,
                allowedMimeTypes: ALLOWED_MIME_TYPES
            });

            if (error) {
                errors.push(`${bucket}: ${error.message || String(error)}`);
                log.error({ bucket, err: error }, 'Could not create storage bucket');
            } else {
                created.push(bucket);
                log.info({ bucket }, 'Created storage bucket');
            }
        } catch (err) {
            errors.push(`${bucket}: ${err.message || String(err)}`);
            log.error({ bucket, err }, 'Creating storage bucket threw');
        }
    }

    const result = { ok: errors.length === 0, created, existing };
    if (errors.length > 0) result.errors = errors;
    return result;
}

module.exports = {
    BUCKETS,
    SIGNED_URL_TTL,
    FILE_SIZE_LIMIT,
    ALLOWED_MIME_TYPES,
    objectPath,
    incidentPath,
    baselinePath,
    uploadScreenshot,
    signPath,
    signPaths,
    ensureBuckets
};
