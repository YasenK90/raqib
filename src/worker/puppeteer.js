'use strict';

const puppeteer = require('puppeteer');
const { isBlockedIP } = require('./ssrf');
const { logger } = require('../config/logger');
const net = require('net');
const dns = require('dns');
const { promisify } = require('util');

const dnsResolve = promisify(dns.resolve);

const log = logger.child({ component: 'puppeteer' });

let browserInstance = null;

// ── Screenshot safety limits ────────────────────────────────────────────────
const MAX_SCREENSHOT_HEIGHT = 4096;   // Cap page capture at 4096px tall
const MAX_SCREENSHOT_BYTES = 5 * 1024 * 1024; // 5MB max screenshot buffer

/**
 * Get or create a shared browser instance.
 * Reuses the browser to avoid repeated cold-starts.
 */
async function getBrowser() {
    if (browserInstance && browserInstance.isConnected()) {
        return browserInstance;
    }

    log.info('Launching browser instance');
    browserInstance = await puppeteer.launch({
        headless: 'new',
        args: [
            // ── Security sandbox args (safe for Debian containerised environments) ──
            '--no-sandbox',
            '--disable-setuid-sandbox',
            '--disable-dev-shm-usage',         // Use /tmp instead of /dev/shm (prevents OOM in Docker)
            '--disable-gpu',
            '--disable-extensions',
            '--disable-background-networking',
            '--disable-default-apps',
            '--disable-sync',
            '--disable-translate',
            '--no-first-run',
            '--disable-infobars',
            '--mute-audio',
            // ── Hardened: limit renderer memory to prevent OOM from malicious pages ──
            '--js-flags=--max-old-space-size=256',
            '--renderer-process-limit=4',
            '--disable-background-timer-throttling'
        ],
        // Resource limits
        timeout: 30000,
        protocolTimeout: 60000
    });

    // Handle unexpected disconnections
    browserInstance.on('disconnected', () => {
        log.warn('Browser disconnected, will recreate on next use');
        browserInstance = null;
    });

    return browserInstance;
}

/**
 * Capture a full-page screenshot of the given URL.
 *
 * @param {string} url — The URL to screenshot
 * @param {Object} [options]
 * @param {number} [options.width=1280] — Viewport width
 * @param {number} [options.height=720] — Viewport height
 * @param {number} [options.timeout=20000] — Navigation timeout in ms
 * @param {string} [options.pinnedIP] — Pre-resolved IP to prevent DNS rebinding
 * @returns {Promise<Buffer>} PNG screenshot buffer
 */
async function captureScreenshot(url, options = {}) {
    const { width = 1280, height = 720, timeout = 20000, pinnedIP } = options;

    const browser = await getBrowser();
    let page = null;

    try {
        page = await browser.newPage();

        // Set viewport
        await page.setViewport({ width, height });

        // Block unnecessary resources to speed up capture
        // + DNS pinning: rewrite requests to use the pre-resolved IP
        await page.setRequestInterception(true);
        const parsedUrl = new URL(url);
        const targetHost = parsedUrl.hostname;

        page.on('request', async (req) => {
            const type = req.resourceType();
            if (['media', 'font', 'websocket'].includes(type)) {
                req.abort();
                return;
            }

            // ── Block non-HTTP(S) protocols (data:, file:, ftp:, etc.) ──
            const reqUrlStr = req.url();
            try {
                const reqUrl = new URL(reqUrlStr);
                if (!['http:', 'https:'].includes(reqUrl.protocol)) {
                    log.warn({ url: reqUrlStr, type }, 'Blocked non-HTTP protocol in sub-resource');
                    req.abort();
                    return;
                }

                // ── Block sub-resource requests to internal/private IPs ──
                const reqHost = reqUrl.hostname;
                if (net.isIP(reqHost)) {
                    if (isBlockedIP(reqHost)) {
                        log.warn({ url: reqUrlStr, ip: reqHost }, 'Blocked sub-resource to internal IP');
                        req.abort();
                        return;
                    }
                } else if (reqHost !== targetHost) {
                    // Resolve third-party hostnames and block if they point to internal IPs
                    try {
                        const ips = await dnsResolve(reqHost);
                        if (ips.some(ip => isBlockedIP(ip))) {
                            log.warn({ url: reqUrlStr, host: reqHost, ips }, 'Blocked sub-resource resolving to internal IP');
                            req.abort();
                            return;
                        }
                    } catch {
                        // DNS failure for sub-resource — allow (non-critical, page may still render)
                    }
                }
            } catch {
                // Malformed URL — block it
                req.abort();
                return;
            }

            // DNS pinning: rewrite the initial navigation to use the resolved IP
            if (pinnedIP && req.isNavigationRequest()) {
                const reqUrl = new URL(reqUrlStr);
                if (reqUrl.hostname === targetHost) {
                    reqUrl.hostname = pinnedIP;
                    req.continue({
                        url: reqUrl.toString(),
                        headers: {
                            ...req.headers(),
                            Host: targetHost
                        }
                    });
                    return;
                }
            }

            req.continue();
        });

        // Navigate and wait for network idle
        await page.goto(url, {
            waitUntil: 'networkidle2',
            timeout
        });

        // Small delay for late-rendering JS
        await page.evaluate(() => new Promise(r => setTimeout(r, 1000)));

        // Clip screenshot to max height to prevent memory bombs from tall pages
        // (DOM access must run inside page.evaluate — the linter's no-undef
        // on `document` is a false positive for browser-context code)
        const bodyHeight = await page.evaluate(
            /* eslint-disable-next-line no-undef */
            () => document.body.scrollHeight
        );
        const clipHeight = Math.min(bodyHeight, MAX_SCREENSHOT_HEIGHT);

        const screenshot = await page.screenshot({
            type: 'png',
            clip: { x: 0, y: 0, width, height: clipHeight },
            encoding: 'binary'
        });

        // Guard against oversized buffers
        if (screenshot.length > MAX_SCREENSHOT_BYTES) {
            throw new Error(`Screenshot too large (${(screenshot.length / 1024 / 1024).toFixed(1)}MB > ${MAX_SCREENSHOT_BYTES / 1024 / 1024}MB limit)`);
        }

        return screenshot;
    } finally {
        // ── Critical: always close the page to prevent zombie processes ──
        if (page) {
            try {
                await page.close();
            } catch {
                // Page may already be closed
            }
        }
    }
}

/**
 * Capture raw HTML content of a page.
 * Requires a pinnedIP from prior SSRF validation to prevent DNS rebinding.
 *
 * @param {string} url
 * @param {Object} [options]
 * @param {string} [options.pinnedIP] — Pre-resolved IP to prevent DNS rebinding
 * @returns {Promise<string>} Page HTML
 */
async function captureHtml(url, options = {}) {
    const { pinnedIP } = options;
    const browser = await getBrowser();
    let page = null;

    try {
        page = await browser.newPage();

        // Apply the same request interception + SSRF guards as captureScreenshot
        await page.setRequestInterception(true);
        const parsedUrl = new URL(url);
        const targetHost = parsedUrl.hostname;

        page.on('request', async (req) => {
            const type = req.resourceType();
            if (['media', 'font', 'websocket'].includes(type)) {
                req.abort();
                return;
            }

            const reqUrlStr = req.url();
            try {
                const reqUrl = new URL(reqUrlStr);
                if (!['http:', 'https:'].includes(reqUrl.protocol)) {
                    req.abort();
                    return;
                }

                const reqHost = reqUrl.hostname;
                if (net.isIP(reqHost)) {
                    if (isBlockedIP(reqHost)) {
                        req.abort();
                        return;
                    }
                } else if (reqHost !== targetHost) {
                    try {
                        const ips = await dnsResolve(reqHost);
                        if (ips.some(ip => isBlockedIP(ip))) {
                            req.abort();
                            return;
                        }
                    } catch {
                        // DNS failure for sub-resource — allow
                    }
                }
            } catch {
                req.abort();
                return;
            }

            if (pinnedIP && req.isNavigationRequest()) {
                const reqUrl = new URL(reqUrlStr);
                if (reqUrl.hostname === targetHost) {
                    reqUrl.hostname = pinnedIP;
                    req.continue({
                        url: reqUrl.toString(),
                        headers: { ...req.headers(), Host: targetHost }
                    });
                    return;
                }
            }

            req.continue();
        });

        await page.goto(url, { waitUntil: 'networkidle2', timeout: 20000 });
        const html = await page.content();
        return html;
    } finally {
        if (page) {
            try { await page.close(); } catch { /* cleanup */ }
        }
    }
}

/**
 * Gracefully close the browser instance.
 * Call this on process shutdown.
 */
async function closeBrowser() {
    if (browserInstance) {
        try {
            await browserInstance.close();
        } catch { /* cleanup */ }
        browserInstance = null;
    }
}

// Cleanup on process exit
process.on('SIGINT', closeBrowser);
process.on('SIGTERM', closeBrowser);
process.on('exit', () => {
    if (browserInstance) {
        try { browserInstance.close(); } catch { /* cleanup */ }
    }
});

module.exports = { captureScreenshot, captureHtml, closeBrowser, getBrowser };
