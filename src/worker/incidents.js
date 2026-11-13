'use strict';

// ============================================================================
// Incident lifecycle
// ----------------------------------------------------------------------------
// One open incident per (domain, type), opened once, updated on repeat, closed
// on recovery.
//
// Before this existed, `logIncident` inserted unconditionally: a domain down for
// a day produced 288 rows and 288 alert emails, a certificate 13 days from expiry
// produced 288 ssl_warning rows every day, and because `resolved_at` was never
// written, GET /api/domains/:id/uptime read every incident as still running and
// reported 0% uptime for every day after any outage.
//
// The invariant is enforced by a partial unique index (migration 5), not by the
// lookup below. MAX_CONCURRENT_CHECKS defaults to 5 and an on-demand check can
// run against the same domain as a scheduled one, so the lookup is an
// optimisation and the index is the guarantee — which is why the insert path
// handles a unique violation as a repeat rather than an error.
// ============================================================================

const { supabaseAdmin } = require('../config/supabase');
const { logger } = require('../config/logger');

const log = logger.child({ component: 'incident-lifecycle' });

// Types whose condition can be observed to have cleared. Defacement is absent
// deliberately: after a real defacement the current hash keeps differing from the
// stored baseline, so a "passing" visual check only happens once somebody has
// already reset the baseline. Auto-resolving on it would report an automatic
// recovery that in fact always trails a human action.
const AUTO_RESOLVING_TYPES = new Set(['downtime', 'ssl_warning', 'ssl_expiry', 'dns_change', 'domain_expiry', 'heartbeat_missed']);

const SEVERITY_ORDER = ['low', 'medium', 'high', 'critical'];

const UNIQUE_VIOLATION = '23505';

/** The more severe of two severities. Unknown values sort lowest. */
function higherSeverity(a, b) {
    const ia = SEVERITY_ORDER.indexOf(a);
    const ib = SEVERITY_ORDER.indexOf(b);
    return ib > ia ? b : (SEVERITY_ORDER[ia] || b);
}

function findOpen(domainId, type) {
    return supabaseAdmin
        .from('incident_logs')
        .select('id, severity, status, occurrence_count, details')
        .eq('domain_id', domainId)
        .eq('type', type)
        .neq('status', 'resolved')
        .limit(1)
        .maybeSingle();
}

async function applyRepeat(existing, { severity, details, evidenceError }) {
    const occurrenceCount = (existing.occurrence_count || 1) + 1;

    const newSeverity = higherSeverity(existing.severity, severity);
    const severityRaised = newSeverity !== existing.severity;

    const patch = {
        last_seen_at: new Date().toISOString(),
        occurrence_count: occurrenceCount,
        severity: newSeverity,
        details: mergeDetails(existing.details, details, evidenceError)
    };
    // `status` is deliberately absent: a repeat detection on an acknowledged
    // incident leaves it acknowledged. A known outage that is still down has not
    // become news again.

    const { error } = await supabaseAdmin
        .from('incident_logs')
        .update(patch)
        .eq('id', existing.id);

    if (error) {
        log.error({ err: error, incidentId: existing.id }, 'Failed to update open incident');
    }

    return { id: existing.id, isNew: false, occurrenceCount, severityRaised };
}

function mergeDetails(existingDetails, details, evidenceError) {
    const merged = { ...(existingDetails || {}), ...(details || {}) };
    if (evidenceError) merged.evidence_error = evidenceError;
    else delete merged.evidence_error;
    return merged;
}

/**
 * Open an incident, or fold this detection into the one already open.
 *
 * @returns {Promise<{id: string|null, isNew: boolean, occurrenceCount: number,
 *                     severityRaised: boolean}>}
 *   `isNew` is the notification gate: true exactly once per incident, including
 *   under concurrency, so callers can alert on it without deduplicating again.
 *   `severityRaised` is the second gate: a fold-in that escalates severity
 *   (e.g. a domain_expiry warning lapsing to critical) is news too.
 */
async function openOrUpdateIncident({
    domainId, workspaceId, type, severity, details, screenshotPath = null, evidenceError = null
}) {
    const { data: existing, error: lookupErr } = await findOpen(domainId, type);

    if (lookupErr) {
        log.error({ err: lookupErr, domainId, type }, 'Open-incident lookup failed');
    }

    if (existing) {
        return applyRepeat(existing, { severity, details, evidenceError });
    }

    const { data, error } = await supabaseAdmin
        .from('incident_logs')
        .insert({
            domain_id: domainId,
            workspace_id: workspaceId,
            type,
            severity,
            status: 'open',
            details: mergeDetails(null, details, evidenceError),
            screenshot_path: screenshotPath,
            occurrence_count: 1,
            last_seen_at: new Date().toISOString()
        })
        .select('id')
        .single();

    if (!error) {
        return { id: data?.id || null, isNew: true, occurrenceCount: 1 };
    }

    // Lost the race against a concurrent check for the same domain and type. The
    // other check opened it and will notify, so this one must behave exactly like
    // a repeat — otherwise the alert fires twice and the dedup buys nothing under
    // the concurrency it was built for.
    if (error.code === UNIQUE_VIOLATION) {
        log.debug({ domainId, type }, 'Lost open-incident race; folding into the existing incident');
        const { data: winner } = await findOpen(domainId, type);
        if (winner) {
            return applyRepeat(winner, { severity, details, evidenceError });
        }
        return { id: null, isNew: false, occurrenceCount: 1, severityRaised: false };
    }

    log.error({ err: error, domainId, type }, 'Failed to open incident');
    return { id: null, isNew: false, occurrenceCount: 1, severityRaised: false };
}

/**
 * Close the open incident for a domain and type.
 *
 * Refuses defacement unless `force` is set, because only a person can settle a
 * defacement — see AUTO_RESOLVING_TYPES. The API's accept / false-positive
 * handlers pass `force` with an explicit resolution.
 *
 * @returns {Promise<{resolved: boolean, id: string|null}>} `resolved` is the
 *   notification gate for recovery: true exactly once per incident.
 */
async function resolveOpenIncident({ domainId, type, resolution = 'recovered', force = false }) {
    if (!force && !AUTO_RESOLVING_TYPES.has(type)) {
        return { resolved: false, id: null };
    }

    const { data: existing, error: lookupErr } = await findOpen(domainId, type);

    if (lookupErr) {
        log.error({ err: lookupErr, domainId, type }, 'Open-incident lookup failed during resolve');
        return { resolved: false, id: null };
    }

    if (!existing) {
        return { resolved: false, id: null };
    }

    const now = new Date().toISOString();
    const { error } = await supabaseAdmin
        .from('incident_logs')
        .update({
            status: 'resolved',
            resolved_at: now,
            resolution,
            last_seen_at: now
        })
        .eq('id', existing.id)
        .neq('status', 'resolved');

    if (error) {
        log.error({ err: error, incidentId: existing.id }, 'Failed to resolve incident');
        return { resolved: false, id: null };
    }

    log.info({ incidentId: existing.id, domainId, type, resolution }, 'Incident resolved');
    return { resolved: true, id: existing.id };
}

module.exports = {
    openOrUpdateIncident,
    resolveOpenIncident,
    higherSeverity,
    AUTO_RESOLVING_TYPES,
    SEVERITY_ORDER
};
