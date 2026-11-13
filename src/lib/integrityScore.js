'use strict';

// ============================================================================
// Integrity Score — the number the whole detection engine earns
// ----------------------------------------------------------------------------
// One 0–100 figure per domain aggregating its security posture: certificate
// headroom, registration headroom, DNS/registration stability, open incidents,
// and check freshness. No competitor surfaces anything like it.
//
// Design rules:
//   * Pure function, fully injectable — the score is deterministic from its
//     inputs, recomputes identically, and changes only when inputs change.
//   * VERSION carries the weighting. A score computed by v1 and one by v2 are
//     not comparable; consumers must be able to see which produced a number.
//   * Missing signals (no WHOIS baseline yet, SSL unknown) are neutral, not
//     punishing — a domain never flagged for what we haven't observed.
//   * Every input is clamped before weighting: one bad value cannot nuke or
//     inflate the score past what its component deserves.
// ============================================================================

const VERSION = 1;

const SSL_DAYS_MAX = 60;        // days of cert headroom that earns the full weight
const SSL_WEIGHT = 25;

const DOMAIN_DAYS_MAX = 180;    // days of registration headroom for full weight
const DOMAIN_WEIGHT = 20;

const DNS_WEIGHT = 20;          // split: nameserver stability, registration stability

const OPEN_INCIDENT_WEIGHT = 15;

const CHECK_FRESHNESS_MAX = 24 * 60; // minutes since last check for full weight
const CHECK_FRESHNESS_WEIGHT = 10;

const DEFACEMENT_WEIGHT = 10;   // defaced = 0 for this component, healthy = full

/**
 * @param {number} v
 * @returns {number}
 */
function clamp01(v) {
    if (Number.isNaN(v)) return 0;
    return Math.min(1, Math.max(0, v));
}

/**
 * @param {number} weight
 * @param {number} ratio
 * @returns {number}
 */
function componentPoints(weight, ratio) {
    return weight * clamp01(ratio);
}

/**
 * Compute the Integrity Score for one domain.
 *
 * @param {Object} args
 * @param {string|null} args.sslExpiresAt — ISO date of cert expiry
 * @param {string|null} args.domainExpiresAt — ISO date of registration expiry
 * @param {{nameservers?: string[]}|null} args.dnsBaseline when observed
 * @param {{registrar?: string, expiry?: string, statuses?: string[]}|null} args.whoisBaseline when observed
 * @param {boolean} args.dnsChanged — an open dns_change incident exists
 * @param {boolean} args.whoisChanged — an open whois_change incident exists
 * @param {Array<{type: string, status: string, severity: string}>} args.openIncidents currently open incidents
 * @param {string|null} args.lastCheckedAt — ISO timestamp of the last check
 * @param {boolean} args.isDefaced — the domain's current status is defaced
 * @param {Date} [args.now] injectable
 * @returns {{ score: number, version: number, components: Object }}
 */
function integrityScore(args) {
    const {
        sslExpiresAt, domainExpiresAt, dnsBaseline = null, whoisBaseline = null,
        dnsChanged = false, whoisChanged = false,
        openIncidents = [], lastCheckedAt, isDefaced = false,
        now = new Date(),
    } = args;

    // ── SSL headroom ──
    const sslDays = sslExpiresAt
        ? Math.max(0, (new Date(sslExpiresAt).getTime() - now.getTime()) / 86400000)
        : null;
    const sslPts = sslExpiresAt == null
        ? SSL_WEIGHT  // unknown cert is neutral
        : componentPoints(SSL_WEIGHT, (sslDays ?? 0) / SSL_DAYS_MAX);

    // ── Registration headroom ──
    const domainDays = domainExpiresAt
        ? Math.max(0, (new Date(domainExpiresAt).getTime() - now.getTime()) / 86400000)
        : null;
    const domainPts = domainExpiresAt == null
        ? DOMAIN_WEIGHT
        : componentPoints(DOMAIN_WEIGHT, (domainDays ?? 0) / DOMAIN_DAYS_MAX);

    // ── DNS / registration stability ──
    // Observed-but-stable earns full points; never-observed is neutral (half);
    // a currently-open change incident zeroes its half.
    const dnsPts = dnsChanged ? 0 : componentPoints(DNS_WEIGHT / 2, dnsBaseline ? 1 : 0.5);
    const whoisPts = whoisChanged ? 0 : componentPoints(DNS_WEIGHT / 2, whoisBaseline ? 1 : 0.5);

    // ── Open incidents ──
    // Each open incident costs a share, worst types first; defacement/downtime
    // hurt more than an informational SSL warning.
    /** @type {Record<string, number>} */
    const SEVERITY_COST = { critical: 0.5, high: 0.35, medium: 0.2, low: 0.1 };
    const open = (openIncidents || []).filter(i => i.status !== 'resolved');
    const openCost = open.reduce((acc, i) => acc + (SEVERITY_COST[i.severity] ?? 0.2), 0);
    const incidentPts = OPEN_INCIDENT_WEIGHT * clamp01(1 - openCost);

    // ── Check freshness ──
    const ageMinutes = lastCheckedAt != null
        ? Math.max(0, (now.getTime() - new Date(lastCheckedAt).getTime()) / 60000)
        : null;
    const freshPts = ageMinutes == null
        ? CHECK_FRESHNESS_WEIGHT
        : componentPoints(CHECK_FRESHNESS_WEIGHT, 1 - ageMinutes / CHECK_FRESHNESS_MAX);

    // ── Defacement ──
    const defacementPts = isDefaced ? 0 : DEFACEMENT_WEIGHT;

    const raw = sslPts + domainPts + dnsPts + whoisPts + incidentPts + freshPts + defacementPts;

    // A defacement is an active compromise: it caps the score regardless of
    // how healthy the other components are. 40 = "bad, act now" territory.
    const score = isDefaced ? Math.min(raw, 40) : raw;

    const components = {
        ssl: Math.round(sslPts * 10) / 10,
        domainRegistration: Math.round(domainPts * 10) / 10,
        dnsStability: Math.round((dnsPts + whoisPts) * 10) / 10,
        openIncidents: Math.round(incidentPts * 10) / 10,
        checkFreshness: Math.round(freshPts * 10) / 10,
        defacement: defacementPts,
    };

    return {
        score: Math.round(Math.min(100, Math.max(0, score))),
        version: VERSION,
        components,
    };
}

/**
 * Convenience wrapper for the shapes the routes already hold: a domain row
 * (snake_case columns) plus its incident rows. Derives every argument
 * integrityScore needs, so surfaces don't repeat the derivation.
 *
 * @param {{ssl_expiry_at?: string, dns_baseline?: {nameservers?: string[]}|null, whois_baseline?: {registrar?: string, expiry?: string}|null, last_checked_at?: string, last_status?: string}} domainRow
 * @param {Array<{type: string, status: string, severity: string}>} incidents the domain's incidents (any window)
 * @param {Date} [now]
 */
function scoreForDomain(domainRow, incidents = [], now = new Date()) {
    return integrityScore({
        sslExpiresAt: domainRow.ssl_expiry_at || null,
        domainExpiresAt: domainRow.whois_baseline?.expiry || null,
        dnsBaseline: domainRow.dns_baseline || null,
        whoisBaseline: domainRow.whois_baseline || null,
        dnsChanged: incidents.some(i => i.type === 'dns_change' && i.status !== 'resolved'),
        whoisChanged: incidents.some(i => i.type === 'whois_change' && i.status !== 'resolved'),
        openIncidents: incidents.filter(i => i.status !== 'resolved'),
        lastCheckedAt: domainRow.last_checked_at || null,
        isDefaced: domainRow.last_status === 'defaced',
        now,
    });
}

module.exports = { integrityScore, scoreForDomain, VERSION };
