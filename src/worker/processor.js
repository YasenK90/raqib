'use strict';

require('dotenv').config();

const https = require('https');
const http = require('http');
const tls = require('tls');
const { URL } = require('url');
const { Worker: BullWorker } = require('bullmq');
const { supabaseAdmin } = require('../config/supabase');
const { validateTargetUrl } = require('./ssrf');
const { captureScreenshot } = require('./puppeteer');
const { computeHash, compareHashes } = require('../native/index');
const { sendDefacementAlert } = require('../alerts/whatsapp');
const { sendIncidentEmail, getWorkspaceEmail } = require('../alerts/incidentEmail');
const { createJobLogger, logger } = require('../config/logger');
const { createRedisConnection, QUEUE_NAME } = require('./queue');

// ── Configuration ───────────────────────────────────────────────────────────
const DEFACEMENT_THRESHOLD = parseInt(process.env.DEFACEMENT_THRESHOLD, 10) || 40;
const DOUBLE_TAP_DELAY = parseInt(process.env.DOUBLE_TAP_DELAY_MS, 10) || 30000;
const SSL_WARNING_DAYS = parseInt(process.env.SSL_WARNING_DAYS, 10) || 14;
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
// VISUAL DEFACEMENT CHECK
// ============================================================================

async function visualCheck(url, baselineHash, log, pinnedIP) {
    log.debug('Capturing screenshot');
    const screenshot = await captureScreenshot(url, { pinnedIP });

    const width = 1280;
    const height = 720;
    const currentHash = computeHash(screenshot, width, height);

    if (!baselineHash) {
        log.info({ hash: currentHash }, 'Baseline established');
        return { hash: currentHash, variance: 0, isDefaced: false, screenshot, isBaseline: true };
    }

    const comparison = compareHashes(baselineHash, currentHash, DEFACEMENT_THRESHOLD);
    log.debug({ variance: comparison.variance, isDefaced: comparison.isDefaced }, 'Hash comparison complete');

    return {
        hash: currentHash,
        variance: comparison.variance,
        isDefaced: comparison.isDefaced,
        screenshot,
        isBaseline: false
    };
}

// ============================================================================
// HELPERS
// ============================================================================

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
    let screenshotUrl = null;

    if (screenshot) {
        const filename = `incidents/${domain.workspaceId}/${domain.domainId}/${Date.now()}.png`;
        try {
            const { data, error } = await supabaseAdmin
                .storage
                .from('screenshots')
                .upload(filename, screenshot, { contentType: 'image/png', upsert: false });

            if (!error && data) {
                const { data: urlData } = supabaseAdmin
                    .storage
                    .from('screenshots')
                    .getPublicUrl(filename);
                screenshotUrl = urlData?.publicUrl;
            }
        } catch {
            // Non-critical — log without screenshot URL
        }
    }

    const { data, error } = await supabaseAdmin
        .from('incident_logs')
        .insert({
            domain_id: domain.domainId,
            workspace_id: domain.workspaceId,
            type,
            severity,
            details,
            screenshot_url: screenshotUrl
        })
        .select('id')
        .single();

    if (error) {
        logger.error({ err: error, domainId: domain.domainId }, 'Failed to log incident');
    }

    return data?.id;
}

function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

// ============================================================================
// DOMAIN CHECK — CORE LOGIC (preserved from original)
// ============================================================================

async function checkDomain(jobData, log) {
    const { domainId, url, workspaceId, baselineHash, consecutiveFailures } = jobData;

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
        }

        if (!sslResult.valid) {
            log.error('SSL certificate expired');
            await logIncident(jobData, 'ssl_expiry', 'critical', {
                message: 'SSL certificate has expired',
                expires_at: sslResult.expiresAt
            });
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

        await logIncident(jobData, 'downtime', 'high', {
            status_code: httpResult.statusCode,
            error: httpResult.error || 'Non-2xx/3xx response'
        });

        // Email alert for downtime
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

        await updateDomainStatus(domainId, 'down', {
            consecutive_failures: consecutiveFailures + 1
        });

        return { status: 'down' };
    }

    // ── Step 3: Escalate to visual check ────────────────────────────────
    try {
        const result = await visualCheck(url, baselineHash, log, resolvedIPs?.[0]);

        if (result.isBaseline) {
            // Upload baseline screenshot to storage
            let baselineScreenshotUrl = null;
            const filename = `baselines/${workspaceId}/${domainId}/${Date.now()}.png`;
            try {
                const { error: upErr } = await supabaseAdmin
                    .storage
                    .from('screenshots')
                    .upload(filename, result.screenshot, { contentType: 'image/png', upsert: true });

                if (!upErr) {
                    const { data: urlData } = supabaseAdmin
                        .storage
                        .from('screenshots')
                        .getPublicUrl(filename);
                    baselineScreenshotUrl = urlData?.publicUrl || null;
                }
            } catch {
                // Non-critical
            }

            await supabaseAdmin
                .from('domains')
                .update({
                    baseline_hash: result.hash,
                    baseline_screenshot_url: baselineScreenshotUrl,
                    baseline_set_at: new Date().toISOString()
                })
                .eq('id', domainId);

            await updateDomainStatus(domainId, 'healthy');
            return { status: 'baseline_set' };
        }

        if (result.isDefaced) {
            log.error({ variance: result.variance, threshold: DEFACEMENT_THRESHOLD }, 'DEFACEMENT DETECTED');

            await logIncident(jobData, 'defacement', 'critical', {
                variance: result.variance,
                threshold: DEFACEMENT_THRESHOLD,
                previous_hash: baselineHash,
                current_hash: result.hash
            }, result.screenshot);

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
                        severity: 'critical',
                        details: { variance: result.variance, threshold: DEFACEMENT_THRESHOLD },
                        screenshot_url: null, // screenshot was uploaded by logIncident above
                    });
                    log.info('Incident email sent (defacement)');
                }
            } catch (emailErr) {
                log.error({ err: emailErr }, 'Incident email failed (defacement)');
            }

            await updateDomainStatus(domainId, 'defaced');
            return { status: 'defaced', variance: result.variance };
        }

        log.info({ variance: result.variance }, 'Domain healthy');
        await updateDomainStatus(domainId, 'healthy');
        return { status: 'healthy', variance: result.variance };

    } catch (visualErr) {
        log.error({ err: visualErr }, 'Visual check failed — marking healthy (inconclusive)');
        await updateDomainStatus(domainId, 'healthy');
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
