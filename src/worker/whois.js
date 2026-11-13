'use strict';

// ============================================================================
// WHOIS monitor — phase B: domain expiry + registrar/status baseline
// ----------------------------------------------------------------------------
// Completes the hijack-detection pair begun with the nameserver monitor. Two
// signals:
//
//   * Domain lapse. An expired domain can be re-registered by anyone, which
//     makes expiry the second classic takeover vector next to an NS move.
//     Mirrors the SSL pair: a medium warning inside DOMAIN_EXPIRY_WARNING_DAYS,
//     critical once lapsed, auto-resolved when the renewal is observed.
//   * Registration changes. A registrar move, or a dropped
//     clientTransferProhibited flag, is the administrative sibling of an NS
//     move — critical whois_change, accepted manually (the record verifiably
//     changed, so false_positive is not a thing to record).
//
// The client needs no dependency: WHOIS is a plain port-43 text protocol.
// whois.iana.org names the registry server for a TLD; the registry names the
// registrar's server when it delegates. Parsing is best-effort across the
// common response formats, and an unparseable or refused answer is a skip —
// never evidence.
//
// Pacing matters: registries rate-limit port 43 aggressively (Verisign allows
// roughly one query per second). The sweep runs daily, sequentially, with a
// delay between queries.
// ============================================================================

const net = require('net');
const cron = require('node-cron');
const { supabaseAdmin } = require('../config/supabase');
const { openOrUpdateIncident, resolveOpenIncident } = require('./incidents');
const { notifyIncident } = require('../alerts/dispatch');
const { logger } = require('../config/logger');

const log = logger.child({ component: 'whois-monitor' });

const CRON = process.env.WHOIS_CHECK_CRON || '0 2 * * *';
const QUERY_DELAY_MS = parseInt(process.env.WHOIS_QUERY_DELAY_MS, 10) || 250;
const WARNING_DAYS = parseInt(process.env.DOMAIN_EXPIRY_WARNING_DAYS, 10) || 30;
const BATCH = 500;
const QUERY_TIMEOUT_MS = 8000;

// ── Port-43 client ──────────────────────────────────────────────────────────

function queryServer(server, query) {
    return new Promise((resolve, reject) => {
        let settled = false;
        const chunks = [];
        const settle = (fn, value) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            socket.destroy();
            fn(value);
        };

        const timer = setTimeout(() => settle(reject, new Error(`WHOIS query to ${server} timed out`)), QUERY_TIMEOUT_MS);
        const socket = net.connect(43, server, () => {
            socket.write(`${query}\r\n`);
        });
        socket.setEncoding('utf8');
        socket.on('data', (chunk) => chunks.push(chunk));
        socket.on('error', (err) => settle(reject, err));
        socket.on('close', () => settle(resolve, chunks.join('')));
    });
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// ── Parsing — best effort across the formats registries actually emit ───────

const EXPIRY_LABELS = [
    /^registry expiry date:\s*(.+)$/im,     // RDFF — most gTLD registries incl. .com
    /^expiration date:\s*(.+)$/im,
    /^expiry date:\s*(.+)$/im,
    /^expire:\s*(.+)$/im,                   // .io, several ccTLDs
    /^expires on:\s*(.+)$/im,
    /^paid-till:\s*(.+)$/im,                // .ru
];

const STATUS_LABEL = /^(?:domain status|status):\s*(.+)$/gim;

function parseWhois(text) {
    if (!text) return null;

    let expiresAt = null;
    for (const label of EXPIRY_LABELS) {
        const m = text.match(label);
        if (m) {
            const parsed = new Date(m[1].trim());
            if (!Number.isNaN(parsed.getTime())) {
                expiresAt = parsed.toISOString();
                break;
            }
        }
    }

    // Referral: registries that delegate to the registrar's own server answer
    // with a "Registrar WHOIS Server:" line. A delegated answer often omits the
    // expiry (that is why the referral is followed, not just parsed).
    const referral = (text.match(/^registrar whois server:\s*(.+)$/im) || [])[1];

    const registrar = ((text.match(/^registrar:\s*(.+)$/im) || [])[1] || '').trim() || null;

    // Statuses are a list — collect every line, strip the RDFF URLs registries
    // append (e.g. "clientTransferProhibited https://icann.org/epp#...").
    const statuses = [];
    for (const m of text.matchAll(STATUS_LABEL)) {
        const value = m[1].split(/\s+/)[0].trim();
        if (value && !statuses.includes(value)) statuses.push(value);
    }

    if (!expiresAt && !registrar && statuses.length === 0 && !referral) return null;

    return { expiresAt, registrar, statuses, referral: referral ? referral.trim() : null };
}

// TLD → registry server, learned from IANA and cached for the process lifetime.
const whoisServerCache = new Map();

async function findWhoisServer(hostname) {
    const tld = hostname.split('.').pop().toLowerCase();
    if (whoisServerCache.has(tld)) return whoisServerCache.get(tld);

    const ianaAnswer = await queryServer('whois.iana.org', tld);
    const server = ((ianaAnswer.match(/^whois:\s*(.+)$/im) || [])[1] || '').trim().toLowerCase();
    if (!server) {
        // No port-43 WHOIS for this TLD (e.g. .de) — cache the emptiness so the
        // sweep stops asking every day.
        whoisServerCache.set(tld, null);
        return null;
    }

    whoisServerCache.set(tld, server);
    return server;
}

/**
 * Observe the registration record for a domain.
 *
 * @param {string} hostname
 * @returns {Promise<{registrar: string|null, statuses: string[], expiresAt: string|null}|null>}
 *   null when WHOIS is unavailable or unparseable — a skip, never evidence.
 */
async function observeWhois(hostname) {
    let server = await findWhoisServer(hostname);
    if (!server) return null;

    let answer = await queryServer(server, hostname);
    let parsed = parseWhois(answer);

    // Thin registry answers delegate to the registrar's server — follow the
    // referral once, and prefer the referral's expiry (registries redact it).
    if (parsed?.referral && parsed.referral !== server) {
        try {
            const registrarAnswer = await queryServer(parsed.referral, hostname);
            const registrarParsed = parseWhois(registrarAnswer);
            if (registrarParsed) {
                parsed = {
                    registrar: registrarParsed.registrar || parsed.registrar,
                    statuses: registrarParsed.statuses.length ? registrarParsed.statuses : parsed.statuses,
                    expiresAt: registrarParsed.expiresAt || parsed.expiresAt,
                    referral: null,
                };
            }
        } catch {
            // The referral is best-effort; the registry answer still counts.
        }
    }

    if (!parsed || (!parsed.registrar && parsed.statuses.length === 0 && !parsed.expiresAt)) return null;
    return parsed;
}

// ── Sweep ────────────────────────────────────────────────────────────────────

function daysUntil(iso) {
    return Math.floor((new Date(iso).getTime() - Date.now()) / 86400000);
}

/**
 * One sweep over active domains.
 *
 * @param {Date} [now] — injectable for tests
 * @returns {Promise<{observed: number, flagged: number, recovered: number, changed: number, skipped: number}>}
 */
async function runWhoisSweep(now = new Date()) {
    const { data: domains, error } = await supabaseAdmin
        .from('domains')
        .select(`
            id, url, workspace_id, whois_baseline,
            workspace:workspaces!inner ( subscription_status )
        `)
        .eq('is_active', true)
        .in('workspace.subscription_status', ['trialing', 'active'])
        .limit(BATCH);

    if (error) {
        log.error({ err: error }, 'WHOIS sweep query failed');
        return { observed: 0, flagged: 0, recovered: 0, changed: 0, skipped: 0, error: error.message };
    }

    const stats = { observed: 0, flagged: 0, recovered: 0, changed: 0, skipped: 0 };

    for (const domain of domains || []) {
        const hostname = new URL(domain.url).hostname;
        let observed;
        try {
            observed = await observeWhois(hostname);
        } catch (err) {
            log.debug({ err, domainId: domain.id, hostname }, 'WHOIS query failed — skipping');
            stats.skipped += 1;
            await sleep(QUERY_DELAY_MS);
            continue;
        }

        // Unavailable/unparseable/refused — a skip, never evidence. Rate-limit
        // refusals look like missing fields, not errors.
        if (!observed) {
            stats.skipped += 1;
            await sleep(QUERY_DELAY_MS);
            continue;
        }
        stats.observed += 1;

        const baseline = domain.whois_baseline || null;
        const nextBaseline = {
            registrar: observed.registrar,
            statuses: observed.statuses,
            expiry: observed.expiresAt,
            observedAt: now.toISOString(),
        };

        // ── First observation: record and move on ──
        if (!baseline) {
            const { error: updateErr } = await supabaseAdmin
                .from('domains')
                .update({ whois_baseline: nextBaseline })
                .eq('id', domain.id);
            if (updateErr) log.warn({ err: updateErr, domainId: domain.id }, 'Could not store WHOIS baseline');
            await sleep(QUERY_DELAY_MS);
            continue;
        }

        // ── Expiry: the observable condition (renewal clears it) ──
        if (observed.expiresAt) {
            const days = daysUntil(observed.expiresAt);

            if (days < 0) {
                const incident = await openOrUpdateIncident({
                    domainId: domain.id,
                    workspaceId: domain.workspace_id,
                    type: 'domain_expiry',
                    severity: 'critical',
                    details: { expires_at: observed.expiresAt, days_remaining: days, expired: true },
                });
                // isNew OR a severity raise: a lapse folding into an open
                // medium warning is exactly the moment an operator must hear
                // about it — the warning alone said "soon", this says "now".
                if (incident.isNew || incident.severityRaised) {
                    stats.flagged += 1;
                    log.warn({ domainId: domain.id, hostname, expiresAt: observed.expiresAt }, 'DOMAIN EXPIRED');
                    await notifyIncident({
                        workspaceId: domain.workspace_id,
                        domainId: domain.id,
                        url: domain.url,
                        event: 'opened',
                        incident: {
                            id: incident.id, type: 'domain_expiry', severity: 'critical', status: 'open',
                            details: { expires_at: observed.expiresAt, days_remaining: days, expired: true },
                        },
                    });
                }
            } else if (days < WARNING_DAYS) {
                const incident = await openOrUpdateIncident({
                    domainId: domain.id,
                    workspaceId: domain.workspace_id,
                    type: 'domain_expiry',
                    severity: 'medium',
                    details: { expires_at: observed.expiresAt, days_remaining: days, expired: false },
                });
                if (incident.isNew) {
                    stats.flagged += 1;
                    log.info({ domainId: domain.id, hostname, daysRemaining: days }, 'Domain expiry warning');
                    await notifyIncident({
                        workspaceId: domain.workspace_id,
                        domainId: domain.id,
                        url: domain.url,
                        event: 'opened',
                        incident: {
                            id: incident.id, type: 'domain_expiry', severity: 'medium', status: 'open',
                            details: { expires_at: observed.expiresAt, days_remaining: days, expired: false },
                        },
                    });
                }
            } else {
                // Renewed past the warning boundary — same contract as the SSL
                // pair's renewal recovery.
                const closed = await resolveOpenIncident({ domainId: domain.id, type: 'domain_expiry' });
                if (closed.resolved) {
                    stats.recovered += 1;
                    await notifyIncident({
                        workspaceId: domain.workspace_id,
                        domainId: domain.id,
                        url: domain.url,
                        event: 'resolved',
                        incident: { id: closed.id, type: 'domain_expiry', severity: 'medium', status: 'resolved', details: {} },
                    });
                }
            }
        }

        // ── Registration change: registrar or statuses vs baseline ──
        // Expiry is excluded deliberately: it moves on every renewal.
        const changed = baseline.registrar !== observed.registrar
            || (baseline.statuses || []).join('|') !== observed.statuses.join('|');

        if (changed) {
            const incident = await openOrUpdateIncident({
                domainId: domain.id,
                workspaceId: domain.workspace_id,
                type: 'whois_change',
                severity: 'critical',
                details: {
                    previous: { registrar: baseline.registrar, statuses: baseline.statuses || [] },
                    current: { registrar: observed.registrar, statuses: observed.statuses },
                },
            });

            if (incident.isNew) {
                stats.changed += 1;
                log.warn({
                    domainId: domain.id,
                    hostname,
                    registrarFrom: baseline.registrar,
                    registrarTo: observed.registrar
                }, 'WHOIS_CHANGE DETECTED — registration moved');
                await notifyIncident({
                    workspaceId: domain.workspace_id,
                    domainId: domain.id,
                    url: domain.url,
                    event: 'opened',
                    incident: {
                        id: incident.id, type: 'whois_change', severity: 'critical', status: 'open',
                        details: {
                            previous: { registrar: baseline.registrar, statuses: baseline.statuses || [] },
                            current: { registrar: observed.registrar, statuses: observed.statuses },
                        },
                    },
                });
            }
        }

        // The baseline advances on unchanged sweeps only. While a whois_change
        // sits open it stays pinned to the pre-change reference, exactly like
        // the DNS baseline: the incident's `previous` evidence remains the set
        // the operator was actually alerted about, and a later fold-in shows
        // reference → now instead of rewriting history. The operator's accept
        // is what re-baselines.
        if (!changed) {
            const { error: updateErr } = await supabaseAdmin
                .from('domains')
                .update({ whois_baseline: nextBaseline })
                .eq('id', domain.id);
            if (updateErr) log.warn({ err: updateErr, domainId: domain.id }, 'Could not advance WHOIS baseline');
        }

        await sleep(QUERY_DELAY_MS);
    }

    return stats;
}

/** Start the daily cron. Worker-owned, like the other monitors. */
function startWhoisMonitor() {
    if (process.env.WHOIS_MONITOR_ENABLED === 'false') {
        log.info('WHOIS monitor disabled (WHOIS_MONITOR_ENABLED=false)');
        return null;
    }

    log.info({ cron: CRON, warningDays: WARNING_DAYS, queryDelayMs: QUERY_DELAY_MS }, 'Starting WHOIS monitor');
    return cron.schedule(CRON, () => {
        runWhoisSweep().catch(err => log.error({ err }, 'WHOIS sweep failed'));
    }, { timezone: 'Asia/Dubai' });
}

module.exports = { observeWhois, runWhoisSweep, startWhoisMonitor, parseWhois };
// Test hook (after the public exports): the TLD→server cache is process-global
// by design, so tests seed it instead of querying whois.iana.org.
module.exports.__whoisServerCache = whoisServerCache;
