'use strict';

// ============================================================================
// DNS hijack detection — phase A: nameserver baseline
// ----------------------------------------------------------------------------
// The most common signal of a domain hijack is an authoritative nameserver
// move: point the domain at DNS the attacker controls, and the A record can go
// anywhere afterwards — including to a pixel-perfect copy of the site that
// quietly harvests credentials. The visual and content detectors keep running
// either way (they fetch whatever the new DNS serves), so this monitor is the
// one that says "the answer is coming from somewhere new".
//
// One sweep per DNS_CHECK_CRON (default hourly — NS changes are rare, and an
// hour is a fine detection bound for an event an attacker wants silent). For
// each active domain: resolve the NS set, compare against the stored baseline.
//
//   * no baseline  → store it; the first observation is never an incident
//   * same         → auto-resolve any open dns_change (the operator already
//                    knows; the domain moved back)
//   * different    → open a critical dns_change incident with both NS sets as
//                    evidence; the dispatcher notifies on the usual channels
//
// A-record changes are deliberately out of scope for phase A: CDNs, load
// balancers and hosts move A records routinely, and paging on them would teach
// users to ignore the channel. NS changes are the hijack signal.
//
// Resolution is manual and one-sided: `accepted` (the change is legitimate —
// re-observe and re-baseline) via the same owner/admin resolve endpoint
// defacement uses. `false_positive` does not exist here — the nameservers
// verifiably did change.
// ============================================================================

const dns = require('dns');
const { promisify } = require('util');
const cron = require('node-cron');
const { supabaseAdmin } = require('../config/supabase');
const { openOrUpdateIncident, resolveOpenIncident } = require('./incidents');
const { processConfirmation, WORKER_REGION } = require('./regions');
const { notifyIncident } = require('../alerts/dispatch');
const { logger } = require('../config/logger');

const log = logger.child({ component: 'dns-monitor' });

const CRON = process.env.DNS_CHECK_CRON || '0 * * * *';
const BATCH = 1000;

// Dedicated resolver, OS servers — same discipline as ssrf.js. DNS-sec-style
// validation is out of scope; this is change *detection*, not resolution trust.
const resolver = new dns.Resolver();
resolver.setServers(dns.getServers());
const resolveNs = promisify(resolver.resolveNs.bind(resolver));

/**
 * Observe the authoritative nameservers for a hostname.
 *
 * @param {string} hostname
 * @returns {Promise<string[]>} sorted NS set (sort makes comparison order-stable)
 */
async function observeNameservers(hostname) {
    const records = await resolveNs(hostname);
    return [...(records || [])].sort();
}

function sameNameservers(a, b) {
    return Array.isArray(a) && Array.isArray(b)
        && a.length === b.length
        && a.every((ns, i) => ns === b[i]);
}

/**
 * One sweep over active domains.
 *
 * @param {Date} [now] — injectable for tests
 * @returns {Promise<{observed: number, rebaselined: number, flagged: number, recovered: number}>}
 */
async function runDnsSweep(now = new Date()) {
    const { data: domains, error } = await supabaseAdmin
        .from('domains')
        .select(`
            id, url, workspace_id, dns_baseline,
            workspace:workspaces!inner ( subscription_status )
        `)
        .eq('is_active', true)
        .in('workspace.subscription_status', ['trialing', 'active'])
        .limit(BATCH);

    if (error) {
        log.error({ err: error }, 'DNS sweep query failed');
        return { observed: 0, rebaselined: 0, flagged: 0, recovered: 0, error: error.message };
    }

    const stats = { observed: 0, rebaselined: 0, flagged: 0, recovered: 0 };

    for (const domain of domains || []) {
        const hostname = new URL(domain.url).hostname;
        let current;
        try {
            current = await observeNameservers(hostname);
        } catch (err) {
            // Resolution failure is a resolver blip, not evidence of a hijack.
            // The uptime check will say so if the domain is actually gone.
            log.debug({ err, domainId: domain.id, hostname }, 'NS resolution failed — skipping');
            continue;
        }

        if (!current || current.length === 0) continue;
        stats.observed += 1;

        const baseline = domain.dns_baseline?.nameservers || null;

        // First observation: record and move on. Never flag what we have no
        // reference for.
        if (!baseline) {
            const { error: updateErr } = await supabaseAdmin
                .from('domains')
                .update({ dns_baseline: { nameservers: current, observedAt: now.toISOString() } })
                .eq('id', domain.id);
            if (updateErr) log.warn({ err: updateErr, domainId: domain.id }, 'Could not store DNS baseline');
            stats.rebaselined += 1;
            continue;
        }

        if (sameNameservers(baseline, current)) {
            // Same as ever — but if a change was flagged and the domain moved
            // back, that is a recovery the operator is entitled to hear about.
            const closed = await resolveOpenIncident({ domainId: domain.id, type: 'dns_change' });
            if (closed.resolved) {
                stats.recovered += 1;
                log.info({ domainId: domain.id, incidentId: closed.id }, 'DNS change reverted — incident recovered');
                await notifyIncident({
                    workspaceId: domain.workspace_id,
                    domainId: domain.id,
                    url: domain.url,
                    incident: { id: closed.id, type: 'dns_change', severity: 'critical', status: 'resolved', details: {} },
                    event: 'resolved',
                });
            }
            continue;
        }

        // Changed. Corroboration first: DNS answers legitimately differ per
        // region (GeoDNS), so a change seen by one region is `suspected` —
        // recorded, not paged — until REGIONS_CONFIRM_MIN regions agree
        // inside the window. Single-region: confirmed immediately, and the
        // lifecycle dedups (a still-open dns_change folds this observation
        // in: occurrence bump, no repeat alert).
        const confirmation = await processConfirmation(domain.id, 'dns_change', WORKER_REGION);
        if (!confirmation.confirmed) {
            log.info({
                domainId: domain.id,
                hostname,
                regions: confirmation.regions,
                confirmMin: confirmation.confirmMin
            }, 'DNS change suspected — awaiting regional corroboration');
            stats.suspected = (stats.suspected || 0) + 1;
            continue;
        }

        const incident = await openOrUpdateIncident({
            domainId: domain.id,
            workspaceId: domain.workspace_id,
            type: 'dns_change',
            severity: 'critical',
            details: {
                previous_nameservers: baseline,
                current_nameservers: current,
                region: WORKER_REGION,
                confirmation_regions: confirmation.regions,
            },
        });

        stats.flagged += 1;

        if (incident.isNew) {
            log.warn({
                domainId: domain.id,
                hostname,
                from: baseline,
                to: current
            }, 'DNS_CHANGE DETECTED — authoritative nameservers moved');
            await notifyIncident({
                workspaceId: domain.workspace_id,
                domainId: domain.id,
                url: domain.url,
                event: 'opened',
                incident: {
                    id: incident.id,
                    type: 'dns_change',
                    severity: 'critical',
                    status: 'open',
                    details: { previous_nameservers: baseline, current_nameservers: current },
                },
            });
        }
    }

    return stats;
}

/** Start the cron. Worker-owned, like the scheduler and the other sweeps. */
function startDnsMonitor() {
    if (process.env.DNS_MONITOR_ENABLED === 'false') {
        log.info('DNS monitor disabled (DNS_MONITOR_ENABLED=false)');
        return null;
    }

    log.info({ cron: CRON }, 'Starting DNS monitor');
    // Boot run: a domain added while the worker was down gets its baseline
    // now rather than waiting out the first interval.
    runDnsSweep().catch(err => log.error({ err }, 'Boot DNS sweep failed'));

    return cron.schedule(CRON, () => {
        runDnsSweep().catch(err => log.error({ err }, 'DNS sweep failed'));
    }, { timezone: 'Asia/Dubai' });
}

module.exports = { observeNameservers, runDnsSweep, startDnsMonitor };
