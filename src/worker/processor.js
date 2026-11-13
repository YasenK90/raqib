'use strict';

require('dotenv').config();

const https = require('https');
const http = require('http');
const tls = require('tls');
const net = require('net');
const { URL } = require('url');
const { Worker: BullWorker } = require('bullmq');
const { supabaseAdmin } = require('../config/supabase');
const { validateTargetUrl } = require('./ssrf');
const { capturePage } = require('./puppeteer');
const { computeHash, compareHashes } = require('../native/index');
const { decodePngToRgba } = require('./image');
const { processConfirmation } = require('./regions');
const { extractStackProfile, sameProfile } = require('./stackFingerprint');
const { getAdvisories } = require('./cveFeed');
const { matchAdvisories } = require('../lib/stackMatch');
const { publishWorkspaceEvent } = require('../lib/eventBus');
const observability = require('../config/observability');
const { fingerprint, compare: compareContent } = require('./content');
const { assess, confirmSignals } = require('./contentPolicy');
const { notifyIncident } = require('../alerts/dispatch');
const { BUCKETS, incidentPath, baselinePath, uploadScreenshot } = require('../storage/screenshots');
const { openOrUpdateIncident, resolveOpenIncident } = require('./incidents');
const { createJobLogger, logger } = require('../config/logger');
const { createRedisConnection, queueNameFor } = require('./queue');
const { WORKER_REGION } = require('./regions');

// ── Configuration ───────────────────────────────────────────────────────────
const DEFACEMENT_THRESHOLD = parseInt(process.env.DEFACEMENT_THRESHOLD, 10) || 40;
const DOUBLE_TAP_DELAY = parseInt(process.env.DOUBLE_TAP_DELAY_MS, 10) || 30000;
const SSL_WARNING_DAYS = parseInt(process.env.SSL_WARNING_DAYS, 10) || 14;
// The content double-tap. Shorter than the uptime one: we are waiting out a
// carousel or an ad rotation, not a server restart.
const CONTENT_RECHECK_DELAY = parseInt(process.env.CONTENT_RECHECK_DELAY_MS, 10) || 8000;
const MAX_CONCURRENT = parseInt(process.env.MAX_CONCURRENT_CHECKS, 10) || 5;

// ============================================================================
// HTTP STATUS CHECK
// ============================================================================

const MAX_REDIRECTS = 5;

function httpCheck(url, { pinnedIP, timeoutMs } = {}) {
    // Total deadline for the WHOLE chain, not just one hop: a server dribbling
    // one byte every few seconds resets an idle timer forever, and a check
    // that never settles holds a concurrency slot for the whole stretch.
    const totalMs = timeoutMs || parseInt(process.env.HTTP_CHECK_TIMEOUT_MS, 10) || 20000;
    const deadline = Date.now() + totalMs;

    // One GET against a single URL. Redirects are NOT followed by Node core —
    // and previously a 30x counted as UP while the pinned-IP lookup only
    // covered the first hop: an open redirect on the monitored host pointed
    // the "up" verdict at an unvalidated destination. Now each hop is
    // followed manually, re-resolved through the SSRF blocklist, and pinned.
    function singleGet(targetUrl, pinned) {
        return new Promise((resolve, reject) => {
            const parsed = new URL(targetUrl);
            const client = parsed.protocol === 'https:' ? https : http;

            const options = { timeout: 15000 };
            if (pinned) {
                options.lookup = (_hostname, opts, cb) => {
                    process.nextTick(() => cb(null, pinned, net.isIP(pinned)));
                };
            }

            let settled = false;
            let req;
            const settle = (fn, value) => {
                if (settled) return;
                settled = true;
                fn(value);
            };
            setTimeout(() => {
                if (req) req.destroy(new Error('HTTP check timed out'));
                settle(reject, new Error('HTTP check timed out'));
            }, Math.max(1000, deadline - Date.now()));
            // The timer handle is never cleared by design — see the deadline
            // comment above; the promise, once settled, is unaffected.

            req = client.get(targetUrl, options, (res) => {
                res.resume();
                settle(resolve, { statusCode: res.statusCode, headers: res.headers });
            });

            req.on('timeout', () => {
                req.destroy();
                settle(reject, new Error('HTTP check timed out'));
            });

            req.on('error', (err) => settle(reject, err));
        });
    }

    return (async () => {
        let current = url;
        let pinned = pinnedIP || null;

        for (let hops = 0; hops <= MAX_REDIRECTS; hops += 1) {
            // Re-validate every hop through the blocklist — an open redirect
            // on the monitored host must not aim the check at internal space.
            // The first hop keeps the caller's pre-resolved IP (it already
            // passed validateTargetUrl); later hops resolve fresh.
            const res = await singleGet(current, pinned);
            if (res.statusCode < 300 || res.statusCode >= 400) {
                return res;
            }

            const location = res.headers.location;
            if (!location) {
                // A bare 3xx with nowhere to go is not a healthy origin.
                return { statusCode: res.statusCode, headers: res.headers, redirectError: 'redirect_without_location' };
            }
            if (hops === MAX_REDIRECTS) {
                return { statusCode: res.statusCode, headers: res.headers, redirectError: 'redirect_chain_too_long' };
            }

            const next = new URL(location, current);
            if (!/^https?:$/.test(next.protocol)) {
                return { statusCode: res.statusCode, headers: res.headers, redirectError: 'redirect_bad_protocol' };
            }

            // validateTargetUrl THROWS on a blocked/unresolvable target —
            // either way the chain ends, the check reports down.
            try {
                const { validateTargetUrl } = require('./ssrf');
                const validated = await validateTargetUrl(next.toString());
                current = next.toString();
                pinned = validated.resolvedIPs?.[0] || null;
            } catch {
                return { statusCode: res.statusCode, headers: res.headers, redirectError: 'redirect_to_private_address' };
            }
        }

        // Unreachable — the loop returns per iteration.
        return { statusCode: 0, headers: {}, redirectError: 'redirect_chain_too_long' };
    })();
}

// ============================================================================
// SSL CERTIFICATE EXPIRY CHECK
// ============================================================================

function sslCheck(hostname, pinnedIP) {
    return new Promise((resolve, reject) => {
        // Connect to the validated IP, validate the certificate against the
        // hostname (servername keeps SNI and chain verification intact).
        const socket = tls.connect(443, pinnedIP || hostname, {
            servername: hostname,
            timeout: 10000
        }, () => {
            const cert = socket.getPeerCertificate();
            socket.end();

            if (!cert || !cert.valid_to) {
                return resolve({ valid: false, expiresAt: null, daysRemaining: null });
            }

            const expiresAt = new Date(cert.valid_to);
            const daysRemaining = Math.floor((expiresAt - Date.now()) / (1000 * 60 * 60 * 24));

            resolve({ valid: daysRemaining > 0, expiresAt, daysRemaining });
        });

        socket.on('timeout', () => {
            socket.destroy();
            reject(new Error('SSL check timed out'));
        });

        socket.on('error', reject);
    });
}

// ============================================================================
// PAGE CHECK — screenshot and content, from one page load
// ============================================================================

/**
 * Load the page once and derive both detection signals from it.
 *
 * The perceptual hash catches wholesale visual replacement. The content
 * fingerprint catches what it cannot: a single injected line of text, and
 * injections that are invisible by construction — a hidden iframe, an off-screen
 * SEO link block, a miner script. One navigation, two signals; nothing here loads
 * the page twice.
 */
async function pageCheck(url, { baselineHash, baselineContent, log }) {
    log.debug('Capturing page');
    // Phase timings: the profile answer to "which phase eats the check
    // budget" lives in the series, not in a hunch about the language.
    const captureStarted = Date.now();
    const { screenshot, dom, finalUrl, html } = await capturePage(url);
    const pageMs = Date.now() - captureStarted;

    // Puppeteer returns PNG bytes; the hasher wants pixels. Hash the decoded
    // dimensions — the clip height follows the page, not the viewport.
    const hashStarted = Date.now();
    const { rgba, width, height } = await decodePngToRgba(screenshot);
    const currentHash = computeHash(rgba, width, height);
    const hashMs = Date.now() - hashStarted;
    const currentContent = dom ? fingerprint(dom, { finalUrl }) : null;

    if (!baselineHash) {
        log.info({ hash: currentHash, hasContent: !!currentContent }, 'Baseline established');
        return {
            hash: currentHash,
            content: currentContent,
            variance: 0,
            isDefaced: false,
            signals: [],
            screenshot,
            html,
            page_ms: pageMs,
            hash_ms: hashMs,
            finalUrl,
            isBaseline: true
        };
    }

    const comparison = compareHashes(baselineHash, currentHash, DEFACEMENT_THRESHOLD);

    // No content baseline yet (a domain baselined before this feature shipped, or
    // one whose DOM extraction failed): compare nothing rather than treat the
    // whole page as new.
    const signals = (baselineContent && currentContent)
        ? compareContent(baselineContent, currentContent)
        : [];

    log.debug({
        variance: comparison.variance,
        isDefaced: comparison.isDefaced,
        signalCount: signals.length
    }, 'Comparison complete');

    return {
        hash: currentHash,
        content: currentContent,
        variance: comparison.variance,
        isDefaced: comparison.isDefaced,
        signals,
        screenshot,
        html,
        page_ms: pageMs,
        hash_ms: hashMs,
        finalUrl,
        isBaseline: false
    };
}

// ============================================================================
// HELPERS
// ============================================================================

/**
 * Read the stored references for a domain at check time.
 *
 * Kept out of the BullMQ job payload deliberately: a fingerprint carries the
 * page's normalised text, and putting that in every queued job would push the
 * whole monitored fleet's page content through Redis on every cycle. The hash
 * rides along for a reason that matters more: a job enqueued before an
 * operator accepted a defacement but executed after must compare against the
 * *current* reference, not the pre-acceptance snapshot — otherwise the
 * acceptance is re-flagged within minutes of being closed.
 */
async function loadBaselineState(domainId) {
    const { data, error } = await supabaseAdmin
        .from('domains')
        .select('baseline_content, baseline_hash')
        .eq('id', domainId)
        .maybeSingle();

    if (error) {
        logger.warn({ err: error, domainId }, 'Could not read baselines — skipping comparisons');
        return { baselineContent: null, baselineHash: null };
    }

    return {
        baselineContent: data?.baseline_content || null,
        baselineHash: data?.baseline_hash || null,
    };
}

async function updateDomainStatus(domainId, status, extra = {}) {
    await supabaseAdmin
        .from('domains')
        .update({
            last_checked_at: new Date().toISOString(),
            last_status: status,
            consecutive_failures: status === 'healthy' ? 0 : undefined,
            ...extra
        })
        .eq('id', domainId);
}

/**
 * Persist one row in the check-outcome time series (migration 33) and
 * observe the probe metrics. Fire-and-forget: monitoring data must never
 * fail the check itself.
 *
 * @param {string} domainId
 * @param {string} status
 * @param {{ responseMs?: number, region?: string }} [meta]
 */
async function recordCheckResult(domainId, status, { responseMs = null, region = null, phases = {} } = {}) {
    observability.observe('sentinel_probe_duration_seconds', 'Probe duration per check outcome',
        { region: region || 'unknown', outcome: status },
        responseMs != null ? responseMs / 1000 : 0);
    observability.inc('sentinel_probe_results_total', 'Check outcomes',
        { region: region || 'unknown', outcome: status });
    try {
        const { error } = await supabaseAdmin
            .from('check_results')
            .insert({
                domain_id: domainId,
                status,
                response_ms: responseMs,
                region,
                checked_at: new Date().toISOString(),
                // Phase timings (migration 35): the profiling answer lives in
                // the data, not in a language hunch.
                http_ms: phases.httpMs ?? null,
                ssl_ms: phases.sslMs ?? null,
                page_ms: phases.pageMs ?? null,
                hash_ms: phases.hashMs ?? null,
            });
        if (error) throw error;
    } catch (err) {
        logger.warn({ err, domainId, status }, 'Check-result insert failed — stats gap');
    }
}

async function logIncident(domain, type, severity, details, screenshot) {
    // Folds into the already-open incident for this (domain, type) when one
    // exists. `isNew` is true exactly once per incident, including when a
    // concurrent check wins the race, so callers gate notification on it rather
    // than alerting on every detection — which is what produced 288 emails for a
    // day-long outage.
    const incident = await openOrUpdateIncident({
        domainId: domain.domainId,
        workspaceId: domain.workspaceId,
        type,
        severity,
        details
    });

    // Upload only for a newly opened incident: a repeat keeps the first
    // screenshot (the evidence the operator was shown), and uploading on every
    // detection would orphan a fresh PNG in the bucket every five minutes —
    // referenced by no row, invisible to retention.
    if (incident.isNew && screenshot) {
        const path = incidentPath(domain.workspaceId, domain.domainId);
        const upload = await uploadScreenshot(BUCKETS.INCIDENTS, path, screenshot);

        let evidenceError = null;
        if (upload.ok) {
            await supabaseAdmin
                .from('incident_logs')
                .update({ screenshot_path: upload.path })
                .eq('id', incident.id);
        } else {
            // Recorded on the incident so the UI can say the screenshot is
            // unavailable, rather than rendering blank space indistinguishable
            // from "nothing happened". The incident itself still gets written —
            // degraded evidence beats a lost incident.
            evidenceError = upload.error;
            await supabaseAdmin
                .from('incident_logs')
                .update({ details: { ...details, evidence_error: evidenceError } })
                .eq('id', incident.id);
        }
    }

    publishWorkspaceEvent(domain.workspaceId, {
        kind: 'incident',
        domainId: domain.domainId,
        incidentId: incident.id,
        type,
        status: incident.isNew ? 'open' : 'updated',
        at: new Date().toISOString()
    });

    return incident;
}

function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * Send one recovery notification per incident closed during this check.
 *
 * Routed through the dispatcher like every other alert, so a recovery inside a
 * maintenance window stays as quiet as the outage did. Failures are the
 * dispatcher's to swallow — a mail problem must not fail a check that succeeded.
 */
async function notifyRecoveries(recoveries, { domainId, url, workspaceId }, log) {
    if (recoveries.length === 0) return;

    for (const recovery of recoveries) {
        const result = await notifyIncident({
            workspaceId,
            domainId,
            url,
            event: 'resolved',
            incident: {
                id: recovery.incidentId,
                type: recovery.type,
                severity: recovery.severity,
                status: 'resolved',
                details: {}
            }
        });

        log.info({ type: recovery.type, notified: result.notified, reason: result.reason },
            'Recovery notification processed');

        publishWorkspaceEvent(workspaceId, {
            kind: 'incident',
            domainId,
            incidentId: recovery.incidentId,
            type: recovery.type,
            status: 'resolved',
            at: new Date().toISOString()
        });
    }
}

// ============================================================================
// DOMAIN CHECK — CORE LOGIC (preserved from original)
// ============================================================================

async function checkDomain(jobData, log) {
    const { domainId, url, workspaceId, region = 'primary', consecutiveFailures } = jobData;

    // Incidents closed during this check. Collected rather than notified inline so
    // recovery mail goes out once, after the check has actually finished.
    const recoveries = [];

    // ── SSRF Check (returns pinned IPs to prevent DNS rebinding) ──────
    let resolvedIPs;
    try {
        const result = await validateTargetUrl(url);
        resolvedIPs = result.resolvedIPs;
    } catch (ssrfErr) {
        log.warn({ err: ssrfErr }, 'SSRF blocked');
        await updateDomainStatus(domainId, 'down', { error: ssrfErr.message });
        return { status: 'ssrf_blocked' };
    }

    // ── Step 1: Lightweight HTTP + SSL check ────────────────────────────
    let httpResult;
    let sslResult;
    let httpOk = false;

    const httpStarted = Date.now();
    try {
        httpResult = await httpCheck(url, { pinnedIP: resolvedIPs?.[0] });
        // A redirect chain that ended badly (blocked target, too long, no
        // Location) is a DOWN verdict, not an unvalidated "up".
        httpOk = httpResult.statusCode >= 200 && httpResult.statusCode < 400 && !httpResult.redirectError;
        log.debug({ statusCode: httpResult.statusCode, redirectError: httpResult.redirectError || null }, 'HTTP check complete');
    } catch (err) {
        httpResult = { statusCode: 0, error: err.message };
        log.debug({ err }, 'HTTP check failed');
    }
    // Probe latency from this region's vantage — rides into incident details
    // so a downtime report answers "how slow was it, and from where".
    const responseMs = Date.now() - httpStarted;

    // SSL check only for HTTPS domains
    const parsed = new URL(url);
    let sslMs = null;
    if (parsed.protocol === 'https:') {
        const sslStarted = Date.now();
        try {
            sslResult = await sslCheck(parsed.hostname, resolvedIPs?.[0]);
            sslMs = Date.now() - sslStarted;
            log.debug({ daysRemaining: sslResult.daysRemaining }, 'SSL check complete');
        } catch (err) {
            // valid: null = no observation. An unreachable site is a downtime
            // question, not evidence of an expired certificate — conflating
            // them used to open a critical ssl_expiry (and "recover" any open
            // ssl_warning) for every network blip.
            sslResult = { valid: null, error: err.message };
            log.debug({ err }, 'SSL check failed');
        } finally {
            sslMs = Date.now() - sslStarted;
        }
    }

    // ── Handle SSL warnings ─────────────────────────────────────────────
    // Only a real observation (valid true/false) drives incidents; an errored
    // check says nothing about the certificate.
    if (sslResult && sslResult.valid !== null) {
        await supabaseAdmin
            .from('domains')
            .update({ ssl_expiry_at: sslResult.expiresAt })
            .eq('id', domainId);

        if (sslResult.daysRemaining !== null && sslResult.daysRemaining < SSL_WARNING_DAYS) {
            log.warn({ daysRemaining: sslResult.daysRemaining }, 'SSL expiry warning');
            await logIncident(jobData, 'ssl_warning', 'medium', {
                days_remaining: sslResult.daysRemaining,
                expires_at: sslResult.expiresAt
            });
        } else if (sslResult.daysRemaining !== null) {
            // Renewed past the warning boundary. Without this the warning
            // incident stayed open forever and re-fired every cycle — a cert 13
            // days out produced 288 ssl_warning rows a day.
            const closed = await resolveOpenIncident({ domainId, type: 'ssl_warning' });
            if (closed.resolved) {
                log.info({ daysRemaining: sslResult.daysRemaining }, 'SSL warning resolved (certificate renewed)');
                recoveries.push({ type: 'ssl_warning', severity: 'medium', incidentId: closed.id });
            }
        }

        if (!sslResult.valid) {
            log.error('SSL certificate expired');
            await logIncident(jobData, 'ssl_expiry', 'critical', {
                message: 'SSL certificate has expired',
                expires_at: sslResult.expiresAt
            });
        } else {
            const closed = await resolveOpenIncident({ domainId, type: 'ssl_expiry' });
            if (closed.resolved) {
                log.info('SSL expiry resolved (certificate valid again)');
                recoveries.push({ type: 'ssl_expiry', severity: 'critical', incidentId: closed.id });
            }
        }
    }

    // ── Step 2: Double-Tap retry if HTTP failed ─────────────────────────
    if (!httpOk) {
        log.info({ statusCode: httpResult.statusCode || 'timeout', retryMs: DOUBLE_TAP_DELAY }, 'First check failed, retrying');

        await sleep(DOUBLE_TAP_DELAY);

        try {
            httpResult = await httpCheck(url, { pinnedIP: resolvedIPs?.[0] });
            httpOk = httpResult.statusCode >= 200 && httpResult.statusCode < 400 && !httpResult.redirectError;
            log.debug({ statusCode: httpResult.statusCode }, 'Retry HTTP check complete');
        } catch (err) {
            httpResult = { statusCode: 0, error: err.message };
            log.debug({ err }, 'Retry HTTP check failed');
        }
    }

    // ── If still down after retry → log downtime incident ───────────────
    if (!httpOk) {
        log.error({ statusCode: httpResult.statusCode, error: httpResult.error }, 'Domain confirmed down');

        // Multi-region: one region seeing down is `suspected` — recorded, not
        // paged. Confirmed when enough regions agree inside the window.
        const confirmation = await processConfirmation(domainId, 'downtime', region);

        const incident = await logIncident(jobData, 'downtime', 'high', {
            status_code: httpResult.statusCode,
            error: httpResult.error || httpResult.redirectError || 'Non-2xx/3xx response',
            response_ms: responseMs,
            region,
            confirmation_regions: confirmation.regions,
        });

        // Alert only when the incident is newly opened AND confirmed. A domain
        // down for a day is one outage, not 288 of them; a single region's
        // network fault is not an outage at all.
        if (incident.isNew && confirmation.confirmed) {
            const dispatched = await notifyIncident({
                workspaceId,
                domainId,
                url,
                incident: {
                    id: incident.id,
                    type: 'downtime',
                    severity: 'high',
                    status: 'open',
                    details: { status_code: httpResult.statusCode, error: httpResult.error }
                }
            });
            log.info({ notified: dispatched.notified, reason: dispatched.reason }, 'Downtime alert processed');
        } else {
            log.info({ occurrences: incident.occurrenceCount }, 'Downtime continues — no repeat alert');
        }

        await updateDomainStatus(domainId, 'down', {
            consecutive_failures: consecutiveFailures + 1
        });
        await recordCheckResult(domainId, 'down', { region, responseMs, phases: { httpMs: responseMs, sslMs, pageMs: null, hashMs: null } });

        await notifyRecoveries(recoveries, { domainId, url, workspaceId }, log);

        return { status: 'down' };
    }

    // ── HTTP is back → close any open downtime incident ─────────────────
    // Placed before the visual check so an inconclusive screenshot cannot keep a
    // resolved outage open. `resolved_at` being written here is what makes
    // GET /api/domains/:id/uptime report a real number: it previously read every
    // incident as still running and returned 0% for every day after any outage.
    {
        const closed = await resolveOpenIncident({ domainId, type: 'downtime' });
        if (closed.resolved) {
            log.info('Downtime resolved — domain reachable again');
            recoveries.push({ type: 'downtime', severity: 'high', incidentId: closed.id });
        }
    }

    // ── Step 3: Escalate to the page check (visual + content) ───────────
    // Declared here, outside the try: the capture-failure catch below still
    // records the check, with null phases (the capture never completed).
    let pageMs = null;
    let hashMs = null;
    try {
        // Fetched here rather than carried in the job payload: a fingerprint holds
        // normalised page text, and multiplying that across every queued job would
        // put the whole fleet's page content into Redis on every cycle.
        const { baselineContent, baselineHash: currentBaselineHash } = await loadBaselineState(domainId);

        const result = await pageCheck(url, {
            baselineHash: currentBaselineHash,
            baselineContent,
            log
        });
        pageMs = result.page_ms ?? null;
        hashMs = result.hash_ms ?? null;

        // Stack fingerprint (migration 36): extracted from data already in
        // memory — headers + the rendered HTML. Persisted only when changed;
        // the stack-CVE matcher reads the stored profile.
        try {
            const profile = extractStackProfile(result.html, httpResult.headers, null);
            if (profile && !sameProfile(profile, jobData.stackBaseline)) {
                const { error: stackErr } = await supabaseAdmin
                    .from('domains')
                    .update({ stack_baseline: profile })
                    .eq('id', domainId);
                if (stackErr) throw stackErr;
            }

            // Stack-CVE matching (noise policy: KEV-only incidents). The
            // matcher reads the hourly advisory cache; a NEW KEV match opens
            // one incident (the (domain, type) dedup folds repeats), and a
            // version leaving the profile resolves the open one.
            const matches = matchAdvisories(
                profile || jobData.stackBaseline,
                await getAdvisories()
            );
            if (matches.incidents.length > 0) {
                const match = matches.incidents[0];
                const incident = await logIncident(jobData, 'vulnerable_stack', 'high', {
                    cve_id: match.cveId,
                    title: match.title,
                    cvss: match.cvss,
                    product: match.product,
                    matched_version: match.matchedVersion,
                    kev: true,
                });
                if (incident.isNew) {
                    log.error({ cve: match.cveId, product: match.product, version: match.matchedVersion }, 'VULNERABLE STACK — known-exploited CVE in the site’s software');
                    await notifyIncident({
                        workspaceId,
                        domainId,
                        url,
                        incident: {
                            id: incident.id,
                            type: 'vulnerable_stack',
                            severity: 'high',
                            status: 'open',
                            details: { cve_id: match.cveId, title: match.title, product: match.product, matched_version: match.matchedVersion }
                        }
                    });
                } else {
                    log.info({ cve: match.cveId }, 'Vulnerable stack continues — no repeat alert');
                }
            } else {
                const closed = await resolveOpenIncident({ domainId, type: 'vulnerable_stack' });
                if (closed.resolved) {
                    log.info({ domainId }, 'Vulnerable stack resolved — the vulnerable version left the profile');
                    recoveries.push({ type: 'vulnerable_stack', severity: 'high', incidentId: closed.id });
                }
            }
        } catch (stackErr) {
            log.warn({ err: stackErr, domainId }, 'Stack fingerprint/matching failed');
        }

        if (result.isBaseline) {
            // Upload baseline screenshot to storage
            const path = baselinePath(workspaceId, domainId);
            const upload = await uploadScreenshot(
                BUCKETS.BASELINES, path, result.screenshot, { upsert: true }
            );

            if (!upload.ok) {
                log.warn({ err: upload.error }, 'Baseline screenshot upload failed — hash still recorded');
            }

            const setAt = new Date().toISOString();
            await supabaseAdmin
                .from('domains')
                .update({
                    baseline_hash: result.hash,
                    baseline_screenshot_path: upload.path,
                    baseline_set_at: setAt,
                    // Both baselines come from this one capture, always.
                    baseline_content: result.content,
                    baseline_content_at: result.content ? setAt : null
                })
                .eq('id', domainId);

            await updateDomainStatus(domainId, 'healthy');
            await recordCheckResult(domainId, 'healthy', { region, responseMs, phases: { httpMs: responseMs, sslMs, pageMs, hashMs } });
            await notifyRecoveries(recoveries, { domainId, url, workspaceId }, log);
            return { status: 'baseline_set' };
        }

        // ── Content assessment, with a double-tap for weak evidence ──────
        let verdict = assess(result.signals);

        if (verdict.shouldAlert && verdict.requiresRecheck && !result.isDefaced) {
            // Nothing high-confidence fired, so the case rests on drift and
            // corroboration — exactly the pattern a rotating carousel, an ad slot
            // or a personalised block produces. Look again, and keep only what is
            // still there. Same reasoning as the uptime double-tap.
            log.info({ codes: verdict.codes, score: verdict.score }, 'Content change needs corroboration — rechecking');
            await sleep(CONTENT_RECHECK_DELAY);

            try {
                const second = await pageCheck(url, {
                    baselineHash: currentBaselineHash,
                    baselineContent,
                    log
                });
                const confirmed = confirmSignals(result.signals, second.signals);
                verdict = assess(confirmed);

                if (!verdict.shouldAlert) {
                    log.info({ before: result.signals.length, after: confirmed.length },
                        'Content change did not survive the recheck — treating as dynamic content');
                }
            } catch (recheckErr) {
                // A failed recheck is not evidence of tampering. Stay quiet.
                log.warn({ err: recheckErr }, 'Content recheck failed — not alerting on unconfirmed signals');
                verdict = assess([]);
            }
        }

        const contentDefaced = verdict.shouldAlert;

        if (result.isDefaced || contentDefaced) {
            // The visual hash is the louder signal — it means the page a visitor
            // sees has been replaced — so it sets critical when it fires.
            const severity = result.isDefaced ? 'critical' : verdict.severity;
            const detectedBy = [
                ...(result.isDefaced ? ['visual_hash'] : []),
                ...(contentDefaced ? ['content'] : [])
            ];

            log.error({
                variance: result.variance,
                threshold: DEFACEMENT_THRESHOLD,
                detectedBy,
                signals: verdict.codes,
                score: verdict.score
            }, 'DEFACEMENT DETECTED');

            const confirmation = await processConfirmation(domainId, 'defacement', region);

            const incident = await logIncident(jobData, 'defacement', severity, {
                variance: result.variance,
                threshold: DEFACEMENT_THRESHOLD,
                previous_hash: currentBaselineHash,
                current_hash: result.hash,
                detected_by: detectedBy,
                // Named observations, not a verdict — this is what the evidence UI
                // renders and what tells an operator *what* changed.
                signals: verdict.signals,
                signal_score: verdict.score,
                signal_threshold: verdict.threshold,
                final_url: result.finalUrl,
                region,
                confirmation_regions: confirmation.regions
            }, result.screenshot);

            // A defacement stays defaced against the stored baseline on every
            // subsequent check. Alerting each time would page an operator every
            // five minutes about a page they have already been told about.
            if (incident.isNew && confirmation.confirmed) {
                const dispatched = await notifyIncident({
                    workspaceId,
                    domainId,
                    url,
                    incident: {
                        id: incident.id,
                        type: 'defacement',
                        severity,
                        status: 'open',
                        details: {
                            variance: result.variance,
                            threshold: DEFACEMENT_THRESHOLD,
                            signals: verdict.codes
                        }
                    },
                    screenshot: result.screenshot
                });
                log.info({
                    notified: dispatched.notified,
                    reason: dispatched.reason,
                    channels: dispatched.channels
                }, 'Defacement alert processed');
            } else {
                log.info({ occurrences: incident.occurrenceCount }, 'Defacement unchanged — no repeat alert');
            }

            await updateDomainStatus(domainId, 'defaced');
            await recordCheckResult(domainId, 'defaced', { region, responseMs, phases: { httpMs: responseMs, sslMs, pageMs, hashMs } });
            await notifyRecoveries(recoveries, { domainId, url, workspaceId }, log);
            return { status: 'defaced', variance: result.variance, detectedBy };
        }

        log.info({ variance: result.variance, signals: verdict.codes }, 'Domain healthy');
        await updateDomainStatus(domainId, 'healthy');
        await recordCheckResult(domainId, 'healthy', { region, responseMs, phases: { httpMs: responseMs, sslMs, pageMs, hashMs } });
        await notifyRecoveries(recoveries, { domainId, url, workspaceId }, log);
        return { status: 'healthy', variance: result.variance };

    } catch (visualErr) {
        log.error({ err: visualErr }, 'Page check failed — marking healthy (inconclusive)');
        await updateDomainStatus(domainId, 'healthy');
        await recordCheckResult(domainId, 'visual_error', { region, responseMs, phases: { httpMs: responseMs, sslMs, pageMs, hashMs } });
        await notifyRecoveries(recoveries, { domainId, url, workspaceId }, log);
        return { status: 'visual_error' };
    }
}

// ============================================================================
// BULLMQ WORKER
// ============================================================================

function startProcessor() {
    logger.info({
        concurrency: MAX_CONCURRENT,
        defacementThreshold: DEFACEMENT_THRESHOLD,
        doubleTapDelay: DOUBLE_TAP_DELAY,
        sslWarningDays: SSL_WARNING_DAYS
    }, 'Starting domain-check worker');

    const worker = new BullWorker(
        queueNameFor(WORKER_REGION),
        async (job) => {
            const log = createJobLogger({
                jobId: job.id,
                domainId: job.data.domainId,
                url: job.data.url,
                cycleId: job.data.cycleId
            });

            log.info({ attempt: job.attemptsMade + 1 }, 'Processing domain check');
            const result = await checkDomain(job.data, log);
            log.info({ result: result.status }, 'Domain check complete');
            return result;
        },
        {
            connection: createRedisConnection(),
            concurrency: MAX_CONCURRENT,
            limiter: {
                max: MAX_CONCURRENT * 2,
                duration: 1000
            }
        }
    );

    worker.on('failed', (job, err) => {
        observability.captureException(err, { surface: 'worker-job-failed', jobId: job?.id });
        logger.error({
            jobId: job?.id,
            domainId: job?.data?.domainId,
            url: job?.data?.url,
            attempt: job?.attemptsMade,
            err
        }, 'Job failed');
    });

    worker.on('error', (err) => {
        logger.error({ err }, 'Worker error');
    });

    return worker;
}

// ============================================================================
// ENTRY POINT — run scheduler + processor in one process
// ============================================================================

// ============================================================================
// PROCESS-LEVEL SAFETY NET + GRACEFUL SHUTDOWN
// ----------------------------------------------------------------------------
// Node ≥ 22 makes unhandled rejections fatal. A detector edge case must cost one
// inconclusive check, not the monitoring fleet. The uncaughtException handler
// keeps the process alive the same way the API's does — the /health/worker
// heartbeat is the backstop for a genuinely wedged worker.
// ============================================================================
if (require.main === module) {
    observability.initObservability({ serviceName: 'sentinel-worker' });
    process.on('unhandledRejection', (reason) => {
        observability.captureException(reason, { surface: 'worker-unhandled-rejection' });
        logger.error({ err: reason }, 'Worker: unhandled promise rejection');
    });
    process.on('uncaughtException', (err) => {
        observability.captureException(err, { surface: 'worker-uncaught-exception' });
        logger.error({ err }, 'Worker: uncaught exception — continuing');
    });
}

if (require.main === module) {
    const { startScheduler } = require('./scheduler');
    startScheduler();
    const worker = startProcessor();

    // Escalation re-fires unacknowledged incidents; retention ages out old
    // resolved-incident screenshots. Both are worker-owned crons, like the
    // scheduler itself.
    const { startEscalationSweep } = require('./escalation');
    startEscalationSweep();
    const { startRetentionCron } = require('./retention');
    startRetentionCron();
    const { startDnsMonitor } = require('./dns');
    startDnsMonitor();
    const { startWhoisMonitor } = require('./whois');
    startWhoisMonitor();
    const { startCveFeedCron } = require('./cveFeed');
    startCveFeedCron();
    const { startHeartbeatMonitor } = require('./heartbeatMonitor');
    startHeartbeatMonitor();
    const { startSelfAlert } = require('./selfAlert');
    startSelfAlert();

    for (const signal of ['SIGTERM', 'SIGINT']) {
        process.on(signal, async () => {
            logger.info({ signal }, 'Worker shutting down');
            try {
                await worker.close();          // finish or release current jobs
                const { closeBrowser } = require('./puppeteer');
                await closeBrowser();
            } catch (err) {
                logger.warn({ err }, 'Worker shutdown cleanup failed');
            }
            process.exit(0);
        });
    }
}

module.exports = { startProcessor, checkDomain, httpCheck };
