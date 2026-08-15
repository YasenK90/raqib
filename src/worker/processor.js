'use strict';

require('dotenv').config();

const https = require('https');
const http = require('http');
const tls = require('tls');
const { URL } = require('url');
const { Worker: BullWorker } = require('bullmq');
const { supabaseAdmin } = require('../config/supabase');
const { validateTargetUrl } = require('./ssrf');
const { capturePage } = require('./puppeteer');
const { computeHash, compareHashes } = require('../native/index');
const { fingerprint, compare: compareContent } = require('./content');
const { assess, confirmSignals } = require('./contentPolicy');
const { sendDefacementAlert } = require('../alerts/whatsapp');
const { sendIncidentEmail, sendRecoveryEmail, getWorkspaceEmail } = require('../alerts/incidentEmail');
const { BUCKETS, incidentPath, baselinePath, uploadScreenshot } = require('../storage/screenshots');
const { openOrUpdateIncident, resolveOpenIncident } = require('./incidents');
const { createJobLogger, logger } = require('../config/logger');
const { createRedisConnection, QUEUE_NAME } = require('./queue');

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

function httpCheck(url) {
    return new Promise((resolve, reject) => {
        const parsed = new URL(url);
        const client = parsed.protocol === 'https:' ? https : http;

        const req = client.get(url, { timeout: 15000 }, (res) => {
            res.resume();
            resolve({ statusCode: res.statusCode, headers: res.headers });
        });

        req.on('timeout', () => {
            req.destroy();
            reject(new Error('HTTP check timed out'));
        });

        req.on('error', reject);
    });
}

// ============================================================================
// SSL CERTIFICATE EXPIRY CHECK
// ============================================================================

function sslCheck(hostname) {
    return new Promise((resolve, reject) => {
        const socket = tls.connect(443, hostname, {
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
async function pageCheck(url, { baselineHash, baselineContent, log, pinnedIP }) {
    log.debug('Capturing page');
    const { screenshot, dom, finalUrl } = await capturePage(url, { pinnedIP });

    const width = 1280;
    const height = 720;
    const currentHash = computeHash(screenshot, width, height);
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
        finalUrl,
        isBaseline: false
    };
}

// ============================================================================
// HELPERS
// ============================================================================

/**
 * Read the stored content fingerprint for a domain.
 *
 * Kept out of the BullMQ job payload deliberately: a fingerprint carries the
 * page's normalised text, and putting that in every queued job would push the
 * whole monitored fleet's page content through Redis on every cycle.
 */
async function loadBaselineContent(domainId) {
    const { data, error } = await supabaseAdmin
        .from('domains')
        .select('baseline_content')
        .eq('id', domainId)
        .maybeSingle();

    if (error) {
        logger.warn({ err: error, domainId }, 'Could not read content baseline — skipping content comparison');
        return null;
    }

    return data?.baseline_content || null;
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

async function logIncident(domain, type, severity, details, screenshot) {
    let screenshotPath = null;
    let evidenceError = null;

    if (screenshot) {
        const path = incidentPath(domain.workspaceId, domain.domainId);
        const upload = await uploadScreenshot(BUCKETS.INCIDENTS, path, screenshot);

        if (upload.ok) {
            screenshotPath = upload.path;
        } else {
            // Recorded on the incident so the UI can say the screenshot is
            // unavailable, rather than rendering blank space indistinguishable
            // from "nothing happened". The incident itself still gets written —
            // degraded evidence beats a lost incident.
            evidenceError = upload.error;
        }
    }

    // Folds into the already-open incident for this (domain, type) when one
    // exists. `isNew` is true exactly once per incident, including when a
    // concurrent check wins the race, so callers gate notification on it rather
    // than alerting on every detection — which is what produced 288 emails for a
    // day-long outage.
    return openOrUpdateIncident({
        domainId: domain.domainId,
        workspaceId: domain.workspaceId,
        type,
        severity,
        details,
        screenshotPath,
        evidenceError
    });
}

function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * Send one recovery email per incident closed during this check.
 *
 * Recovery mail is the counterpart to the open alert: an operator who was told a
 * site went down is entitled to be told it came back, and exactly once. Failures
 * are logged, never thrown — a mail problem must not fail a check that already
 * succeeded.
 */
async function notifyRecoveries(recoveries, { domainId, url, workspaceId }, log) {
    if (recoveries.length === 0) return;

    try {
        const ws = await getWorkspaceEmail(workspaceId);
        if (!ws) return;

        for (const recovery of recoveries) {
            await sendRecoveryEmail(ws, { domainId, url }, recovery);
            log.info({ type: recovery.type }, 'Recovery email sent');
        }
    } catch (err) {
        log.error({ err }, 'Recovery email failed');
    }
}

// ============================================================================
// DOMAIN CHECK — CORE LOGIC (preserved from original)
// ============================================================================

async function checkDomain(jobData, log) {
    const { domainId, url, workspaceId, baselineHash, consecutiveFailures } = jobData;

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

    try {
        httpResult = await httpCheck(url);
        httpOk = httpResult.statusCode >= 200 && httpResult.statusCode < 400;
        log.debug({ statusCode: httpResult.statusCode }, 'HTTP check complete');
    } catch (err) {
        httpResult = { statusCode: 0, error: err.message };
        log.debug({ err }, 'HTTP check failed');
    }

    // SSL check only for HTTPS domains
    const parsed = new URL(url);
    if (parsed.protocol === 'https:') {
        try {
            sslResult = await sslCheck(parsed.hostname);
            log.debug({ daysRemaining: sslResult.daysRemaining }, 'SSL check complete');
        } catch (err) {
            sslResult = { valid: false, error: err.message };
            log.debug({ err }, 'SSL check failed');
        }
    }

    // ── Handle SSL warnings ─────────────────────────────────────────────
    if (sslResult) {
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
                recoveries.push({ type: 'ssl_warning', severity: 'medium' });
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
                recoveries.push({ type: 'ssl_expiry', severity: 'critical' });
            }
        }
    }

    // ── Step 2: Double-Tap retry if HTTP failed ─────────────────────────
    if (!httpOk) {
        log.info({ statusCode: httpResult.statusCode || 'timeout', retryMs: DOUBLE_TAP_DELAY }, 'First check failed, retrying');

        await sleep(DOUBLE_TAP_DELAY);

        try {
            httpResult = await httpCheck(url);
            httpOk = httpResult.statusCode >= 200 && httpResult.statusCode < 400;
            log.debug({ statusCode: httpResult.statusCode }, 'Retry HTTP check complete');
        } catch (err) {
            httpResult = { statusCode: 0, error: err.message };
            log.debug({ err }, 'Retry HTTP check failed');
        }
    }

    // ── If still down after retry → log downtime incident ───────────────
    if (!httpOk) {
        log.error({ statusCode: httpResult.statusCode, error: httpResult.error }, 'Domain confirmed down');

        const incident = await logIncident(jobData, 'downtime', 'high', {
            status_code: httpResult.statusCode,
            error: httpResult.error || 'Non-2xx/3xx response'
        });

        // Email only when the incident is newly opened. A domain down for a day
        // is one outage, not 288 of them.
        if (incident.isNew) {
            try {
                const ws = await getWorkspaceEmail(workspaceId);
                if (ws) {
                    await sendIncidentEmail(ws, { domainId, url }, {
                        type: 'downtime',
                        severity: 'high',
                        details: { status_code: httpResult.statusCode, error: httpResult.error },
                        screenshot_url: null,
                    });
                    log.info('Incident email sent (downtime)');
                }
            } catch (emailErr) {
                log.error({ err: emailErr }, 'Incident email failed (downtime)');
            }
        } else {
            log.info({ occurrences: incident.occurrenceCount }, 'Downtime continues — no repeat alert');
        }

        await updateDomainStatus(domainId, 'down', {
            consecutive_failures: consecutiveFailures + 1
        });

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
            recoveries.push({ type: 'downtime', severity: 'high' });
        }
    }

    // ── Step 3: Escalate to the page check (visual + content) ───────────
    try {
        // Fetched here rather than carried in the job payload: a fingerprint holds
        // normalised page text, and multiplying that across every queued job would
        // put the whole fleet's page content into Redis on every cycle.
        const baselineContent = await loadBaselineContent(domainId);

        const result = await pageCheck(url, {
            baselineHash,
            baselineContent,
            log,
            pinnedIP: resolvedIPs?.[0]
        });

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
                    baselineHash,
                    baselineContent,
                    log,
                    pinnedIP: resolvedIPs?.[0]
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

            const incident = await logIncident(jobData, 'defacement', severity, {
                variance: result.variance,
                threshold: DEFACEMENT_THRESHOLD,
                previous_hash: baselineHash,
                current_hash: result.hash,
                detected_by: detectedBy,
                // Named observations, not a verdict — this is what the evidence UI
                // renders and what tells an operator *what* changed.
                signals: verdict.signals,
                signal_score: verdict.score,
                signal_threshold: verdict.threshold,
                final_url: result.finalUrl
            }, result.screenshot);

            // A defacement stays defaced against the stored baseline on every
            // subsequent check. Alerting each time would page an operator every
            // five minutes about a page they have already been told about.
            if (incident.isNew) {
                // Trigger WhatsApp alert — uses original domain shape expected by sendDefacementAlert
                try {
                    await sendDefacementAlert(
                        { id: domainId, url, workspace_id: workspaceId },
                        result.variance,
                        result.screenshot
                    );
                    log.info('WhatsApp alert sent');
                } catch (alertErr) {
                    log.error({ err: alertErr }, 'WhatsApp alert failed');
                }

                // Email alert for defacement
                try {
                    const ws = await getWorkspaceEmail(workspaceId);
                    if (ws) {
                        await sendIncidentEmail(ws, { domainId, url }, {
                            type: 'defacement',
                            severity,
                            details: {
                                variance: result.variance,
                                threshold: DEFACEMENT_THRESHOLD,
                                signals: verdict.codes
                            },
                            screenshot_url: null, // screenshot was uploaded by logIncident above
                        });
                        log.info('Incident email sent (defacement)');
                    }
                } catch (emailErr) {
                    log.error({ err: emailErr }, 'Incident email failed (defacement)');
                }
            } else {
                log.info({ occurrences: incident.occurrenceCount }, 'Defacement unchanged — no repeat alert');
            }

            await updateDomainStatus(domainId, 'defaced');
            await notifyRecoveries(recoveries, { domainId, url, workspaceId }, log);
            return { status: 'defaced', variance: result.variance, detectedBy };
        }

        log.info({ variance: result.variance, signals: verdict.codes }, 'Domain healthy');
        await updateDomainStatus(domainId, 'healthy');
        await notifyRecoveries(recoveries, { domainId, url, workspaceId }, log);
        return { status: 'healthy', variance: result.variance };

    } catch (visualErr) {
        log.error({ err: visualErr }, 'Page check failed — marking healthy (inconclusive)');
        await updateDomainStatus(domainId, 'healthy');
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
        QUEUE_NAME,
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

if (require.main === module) {
    const { startScheduler } = require('./scheduler');
    startScheduler();
    startProcessor();
}

module.exports = { startProcessor, checkDomain };
