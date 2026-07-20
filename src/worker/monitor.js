'use strict';

require('dotenv').config();

const https = require('https');
const http = require('http');
const tls = require('tls');
const { URL } = require('url');
const cron = require('node-cron');
const { supabaseAdmin } = require('../config/supabase');
const { validateTargetUrl } = require('./ssrf');
const { captureScreenshot } = require('./puppeteer');
const { computeHash, compareHashes } = require('../native/index');
const { sendDefacementAlert } = require('../alerts/whatsapp');

// ── Configuration ───────────────────────────────────────────────────────────
const DEFACEMENT_THRESHOLD = parseInt(process.env.DEFACEMENT_THRESHOLD, 10) || 40;
const DOUBLE_TAP_DELAY = parseInt(process.env.DOUBLE_TAP_DELAY_MS, 10) || 30000;
const SSL_WARNING_DAYS = parseInt(process.env.SSL_WARNING_DAYS, 10) || 14;
const MAX_CONCURRENT = parseInt(process.env.MAX_CONCURRENT_CHECKS, 10) || 5;
const MONITOR_CRON = process.env.MONITOR_CRON || '*/5 * * * *';
const HTTP_TIMEOUT_MS = 15000;

// Keep-alive agents so we reuse TCP connections instead of reconnecting for every check
const httpAgent = new http.Agent({
    keepAlive: true,
    maxSockets: MAX_CONCURRENT * 2
});

const httpsAgent = new https.Agent({
    keepAlive: true,
    maxSockets: MAX_CONCURRENT * 2
});

// ============================================================================
// HTTP STATUS CHECK
// ============================================================================

/**
 * Lightweight HTTP(S) status check.
 * Prefers HEAD (less data), falls back to GET on 405/501.
 * Uses keep-alive agents to minimise TCP churn.
 * @param {string} url
 * @returns {Promise<{statusCode: number, headers: object}>}
 */
function httpCheck(url) {
    return new Promise((resolve, reject) => {
        const parsed = new URL(url);
        const isHttps = parsed.protocol === 'https:';
        const client = isHttps ? https : http;
        const agent = isHttps ? httpsAgent : httpAgent;

        const optionsBase = {
            protocol: parsed.protocol,
            hostname: parsed.hostname,
            port: parsed.port || (isHttps ? 443 : 80),
            path: `${parsed.pathname || ''}${parsed.search || ''}`,
            agent
        };

        let settled = false;

        const performRequest = (method, allowFallback) => {
            const req = client.request({ ...optionsBase, method }, (res) => {
                // For HEAD, some servers respond 405/501; retry with GET once in that case.
                if (allowFallback && method === 'HEAD' && (res.statusCode === 405 || res.statusCode === 501)) {
                    res.resume(); // drain before retrying
                    performRequest('GET', false);
                    return;
                }

                if (settled) {
                    res.resume();
                    return;
                }

                settled = true;
                res.resume(); // consume body to free socket
                resolve({ statusCode: res.statusCode, headers: res.headers });
            });

            req.setTimeout(HTTP_TIMEOUT_MS, () => {
                req.destroy(new Error('HTTP check timed out'));
            });

            req.on('error', (err) => {
                if (settled) return;
                settled = true;
                reject(err);
            });

            req.end();
        };

        // Start with a HEAD request; allow a single fallback to GET when needed.
        performRequest('HEAD', true);
    });
}

// ============================================================================
// SSL CERTIFICATE EXPIRY CHECK
// ============================================================================

/**
 * Check the SSL certificate expiry date for an HTTPS domain.
 * @param {string} hostname
 * @returns {Promise<{valid: boolean, expiresAt: Date|null, daysRemaining: number|null}>}
 */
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

            resolve({
                valid: daysRemaining > 0,
                expiresAt,
                daysRemaining
            });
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

/**
 * Capture a screenshot and compare against the stored baseline hash.
 * @param {string} url
 * @param {string|null} baselineHash — stored perceptual hash
 * @returns {Promise<{hash: string, variance: number, isDefaced: boolean, screenshot: Buffer}>}
 */
async function visualCheck(url, baselineHash) {
    const screenshot = await captureScreenshot(url);

    // We need raw RGBA pixels — use Puppeteer's page.evaluate to get pixel data
    // For now, hash the PNG buffer directly (simplified — in production, decode PNG to RGBA first)
    // Using a rough width/height from the screenshot dimensions
    const width = 1280;
    const height = 720;

    const currentHash = computeHash(screenshot, width, height);

    if (!baselineHash) {
        // First check — establish the baseline
        return {
            hash: currentHash,
            variance: 0,
            isDefaced: false,
            screenshot,
            isBaseline: true
        };
    }

    const comparison = compareHashes(baselineHash, currentHash, DEFACEMENT_THRESHOLD);

    return {
        hash: currentHash,
        variance: comparison.variance,
        isDefaced: comparison.isDefaced,
        screenshot,
        isBaseline: false
    };
}

// ============================================================================
// DOUBLE-TAP CHECK LOGIC
// ============================================================================

/**
 * The "Double-Tap" monitoring logic for a single domain:
 *
 * 1. HTTP status + SSL expiry check (lightweight)
 * 2. If fails → wait 30s → retry (avoid false positives)
 * 3. If still failing → escalate to visual (screenshot + hash) check
 * 4. If hash variance > threshold → record defacement incident → alert
 */
async function checkDomain(domain) {
    const { id, url, agency_id, baseline_hash } = domain;

    console.log(`[Worker] Checking ${url}...`);

    try {
        // ── SSRF Check ─────────────────────────────────────────────────
        await validateTargetUrl(url);
    } catch (ssrfErr) {
        console.error(`[Worker] SSRF blocked for ${url}: ${ssrfErr.message}`);
        await updateDomainStatus(id, 'down', { error: ssrfErr.message });
        return;
    }

    // ── Step 1: Lightweight HTTP + SSL check ──────────────────────────
    let httpResult;
    let sslResult;
    let httpOk = false;

    try {
        httpResult = await httpCheck(url);
        httpOk = httpResult.statusCode >= 200 && httpResult.statusCode < 400;
    } catch (err) {
        httpResult = { statusCode: 0, error: err.message };
    }

    // SSL check only for HTTPS domains
    const parsed = new URL(url);
    if (parsed.protocol === 'https:') {
        try {
            sslResult = await sslCheck(parsed.hostname);
        } catch (err) {
            sslResult = { valid: false, error: err.message };
        }
    }

    // ── Handle SSL warnings ───────────────────────────────────────────
    if (sslResult) {
        await supabaseAdmin
            .from('domains')
            .update({ ssl_expiry_at: sslResult.expiresAt })
            .eq('id', id);

        if (sslResult.daysRemaining !== null && sslResult.daysRemaining < SSL_WARNING_DAYS) {
            await logIncident(domain, 'ssl_warning', 'medium', {
                days_remaining: sslResult.daysRemaining,
                expires_at: sslResult.expiresAt
            });
        }

        if (!sslResult.valid) {
            await logIncident(domain, 'ssl_expiry', 'critical', {
                message: 'SSL certificate has expired',
                expires_at: sslResult.expiresAt
            });
        }
    }

    // ── Step 2: If HTTP failed, apply Double-Tap (retry after delay) ──
    if (!httpOk) {
        console.log(`[Worker] First check failed for ${url} (${httpResult.statusCode || 'timeout'}), retrying in ${DOUBLE_TAP_DELAY / 1000}s...`);

        await sleep(DOUBLE_TAP_DELAY);

        try {
            httpResult = await httpCheck(url);
            httpOk = httpResult.statusCode >= 200 && httpResult.statusCode < 400;
        } catch (err) {
            httpResult = { statusCode: 0, error: err.message };
        }
    }

    // ── If still down after retry → log downtime incident ─────────────
    if (!httpOk) {
        await logIncident(domain, 'downtime', 'high', {
            status_code: httpResult.statusCode,
            error: httpResult.error || 'Non-2xx/3xx response'
        });

        await updateDomainStatus(id, 'down', {
            consecutive_failures: (domain.consecutive_failures || 0) + 1
        });

        return;
    }

    // ── Step 3: Escalate to visual check ──────────────────────────────
    try {
        const result = await visualCheck(url, baseline_hash);

        if (result.isBaseline) {
            // First ever check — save baseline hash
            console.log(`[Worker] ✓ Baseline set for ${url}`);
            await supabaseAdmin
                .from('domains')
                .update({ baseline_hash: result.hash })
                .eq('id', id);
        } else if (result.isDefaced) {
            // ── DEFACEMENT DETECTED ───────────────────────────────────
            console.error(`[Worker] ⚠ DEFACEMENT DETECTED on ${url}! Variance: ${result.variance.toFixed(1)}%`);

            const incidentId = await logIncident(domain, 'defacement', 'critical', {
                variance: result.variance,
                threshold: DEFACEMENT_THRESHOLD,
                previous_hash: baseline_hash,
                current_hash: result.hash
            }, result.screenshot);

            // Trigger WhatsApp emergency alert
            try {
                await sendDefacementAlert(domain, result.variance, result.screenshot);
            } catch (alertErr) {
                console.error(`[Worker] Alert send failed:`, alertErr.message);
            }

            await updateDomainStatus(id, 'defaced');
        } else {
            // All clear
            console.log(`[Worker] ✓ ${url} is healthy (variance: ${result.variance.toFixed(1)}%)`);
            await updateDomainStatus(id, 'healthy');
        }
    } catch (visualErr) {
        console.error(`[Worker] Visual check failed for ${url}:`, visualErr.message);
        // Don't mark as defaced on visual check failure — it's inconclusive
        await updateDomainStatus(id, 'healthy');
    }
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

    // Upload screenshot to Supabase Storage if provided
    if (screenshot) {
        const filename = `incidents/${domain.agency_id}/${domain.id}/${Date.now()}.png`;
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
            domain_id: domain.id,
            agency_id: domain.agency_id,
            type,
            severity,
            details,
            screenshot_url: screenshotUrl
        })
        .select('id')
        .single();

    if (error) {
        console.error(`[Worker] Failed to log incident:`, error.message);
    }

    return data?.id;
}

function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

// ============================================================================
// BATCH PROCESSING
// ============================================================================

/**
 * Process domains in batches to control concurrency.
 */
async function processBatch(domains) {
    for (let i = 0; i < domains.length; i += MAX_CONCURRENT) {
        const batch = domains.slice(i, i + MAX_CONCURRENT);
        await Promise.allSettled(
            batch.map(domain => checkDomain(domain).catch(err => {
                console.error(`[Worker] Unhandled error for ${domain.url}:`, err.message);
            }))
        );
    }
}

// ============================================================================
// MAIN MONITORING LOOP
// ============================================================================

async function runMonitoringCycle() {
    console.log(`\n[Worker] ─── Monitoring cycle started at ${new Date().toISOString()} ───`);

    try {
        // Fetch all active domains that are due for checking
        const { data: domains, error } = await supabaseAdmin
            .from('domains')
            .select('id, url, workspace_id, baseline_hash, last_checked_at, consecutive_failures, check_interval')
            .eq('is_active', true)
            .order('last_checked_at', { ascending: true, nullsFirst: true });

        if (error) {
            console.error('[Worker] Failed to fetch domains:', error.message);
            return;
        }

        if (!domains || domains.length === 0) {
            console.log('[Worker] No active domains to check.');
            return;
        }

        // Filter domains that are due for their next check
        const now = Date.now();
        const dueDomains = domains.filter(d => {
            if (!d.last_checked_at) return true;    // Never checked
            const elapsed = now - new Date(d.last_checked_at).getTime();
            return elapsed >= (d.check_interval || 300) * 1000;
        });

        console.log(`[Worker] ${dueDomains.length}/${domains.length} domains due for checking`);

        if (dueDomains.length > 0) {
            await processBatch(dueDomains);
        }
    } catch (err) {
        console.error('[Worker] Monitoring cycle error:', err.message);
    }

    console.log(`[Worker] ─── Monitoring cycle complete ───\n`);
}

// ============================================================================
// CRON SCHEDULER
// ============================================================================

function startWorker() {
    console.log(`[Worker] Starting monitoring worker...`);
    console.log(`[Worker] Cron schedule: ${MONITOR_CRON}`);
    console.log(`[Worker] Defacement threshold: ${DEFACEMENT_THRESHOLD}%`);
    console.log(`[Worker] Max concurrent checks: ${MAX_CONCURRENT}`);
    console.log(`[Worker] Double-Tap delay: ${DOUBLE_TAP_DELAY / 1000}s`);

    // Run immediately on start
    runMonitoringCycle();

    // Then schedule via cron
    cron.schedule(MONITOR_CRON, runMonitoringCycle, {
        scheduled: true,
        timezone: 'Asia/Dubai'     // MENA-centric default
    });
}

// Run if executed directly
if (require.main === module) {
    startWorker();
}

module.exports = { startWorker, runMonitoringCycle, checkDomain };
