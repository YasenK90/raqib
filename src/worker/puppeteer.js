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

// ── Browser recycling ───────────────────────────────────────────────────────
// Chromium grows across page loads — renderer leaks, ever-growing shared
// state. A long-lived worker never restarts it, so memory creeps for weeks.
// After N captures the browser is closed at the next zero-active-pages moment
// and the following capture relaunches fresh.
let activePages = 0;
let capturesSinceLaunch = 0;
const BROWSER_RECYCLE_AFTER = parseInt(process.env.BROWSER_RECYCLE_AFTER_CHECKS, 10) || 200;

// ── Screenshot safety limits ────────────────────────────────────────────────
const MAX_SCREENSHOT_HEIGHT = 4096;   // Cap page capture at 4096px tall
const MAX_SCREENSHOT_BYTES = 5 * 1024 * 1024; // 5MB max screenshot buffer

// ── Content extraction limits ───────────────────────────────────────────────
// A hostile page can contain a million anchors. These caps bound what crosses the
// CDP boundary and what can end up in a JSONB column.
const MAX_HTML_CHARS = 2 * 1024 * 1024;
const MAX_DOM_NODES = 20000;
const MAX_DOM_ITEMS = 500;
const MAX_DOM_TEXT_CHARS = 200000;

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

// ── DOM observation, gathered inside the page ────────────────────────────────
//
// Extraction runs in the browser rather than by parsing the returned HTML in Node
// for two reasons. Computed style and element geometry only exist on a live page,
// and the hidden-link signal — the one that catches injected SEO spam a screenshot
// cannot see — depends on both. And it avoids adding an HTML-parser dependency to
// re-parse markup the browser has already parsed.
//
// The serialised HTML is still returned alongside, as raw evidence.
//
// Caps everywhere: a hostile page can contain a million anchors, and this object
// crosses the CDP boundary and then lands in a JSONB column.
/* eslint-disable no-undef */
function extractDomObservation(limits) {
    const { maxNodes, maxItems, maxTextChars } = limits;

    const abs = (value) => {
        if (!value) return null;
        try {
            return new URL(value, document.baseURI).href;
        } catch {
            return null;
        }
    };

    const tags = [];
    const all = document.getElementsByTagName('*');
    for (let i = 0; i < all.length && tags.length < maxNodes; i += 1) {
        tags.push(all[i].tagName.toLowerCase());
    }

    const scripts = [];
    for (const el of document.querySelectorAll('script[src]')) {
        if (scripts.length >= maxItems) break;
        const src = abs(el.getAttribute('src'));
        if (src) scripts.push(src);
    }

    const iframes = [];
    for (const el of document.querySelectorAll('iframe[src]')) {
        if (iframes.length >= maxItems) break;
        const src = abs(el.getAttribute('src'));
        if (src) iframes.push(src);
    }

    // An anchor counts as hidden when it is display:none, visibility:hidden,
    // fully transparent, zero-sized, or positioned outside the document. Those
    // five cover the ordinary SEO-spam block; this is not meant to be an
    // exhaustive invisibility engine.
    const links = [];
    const hiddenLinks = [];
    for (const el of document.querySelectorAll('a[href]')) {
        if (links.length >= maxItems && hiddenLinks.length >= maxItems) break;

        const href = abs(el.getAttribute('href'));
        if (!href) continue;
        if (links.length < maxItems) links.push(href);

        let hidden = false;
        try {
            const style = window.getComputedStyle(el);
            const box = el.getBoundingClientRect();
            hidden =
                style.display === 'none' ||
                style.visibility === 'hidden' ||
                parseFloat(style.opacity) === 0 ||
                (box.width === 0 && box.height === 0) ||
                box.bottom < -2000 || box.right < -2000 ||
                parseFloat(style.textIndent) < -1000;
        } catch {
            hidden = false;
        }

        if (hidden && hiddenLinks.length < maxItems) hiddenLinks.push(href);
    }

    const forms = [];
    for (const el of document.querySelectorAll('form')) {
        if (forms.length >= maxItems) break;
        forms.push({
            action: abs(el.getAttribute('action')) || document.location.href,
            method: (el.getAttribute('method') || 'get').toLowerCase()
        });
    }

    const canonicalEl = document.querySelector('link[rel="canonical"]');
    const robotsEl = document.querySelector('meta[name="robots"]');

    return {
        title: document.title || null,
        // innerText, not textContent: it reflects what is actually rendered, so
        // script and style bodies and display:none blocks are already excluded.
        text: (document.body ? document.body.innerText : '').slice(0, maxTextChars),
        tags,
        scripts,
        iframes,
        links,
        hiddenLinks,
        forms,
        canonical: canonicalEl ? abs(canonicalEl.getAttribute('href')) : null,
        robots: robotsEl ? robotsEl.getAttribute('content') : null,
        finalUrl: document.location.href
    };
}
/* eslint-enable no-undef */

/**
 * Load a page once and return everything a check needs from it.
 *
 * One navigation yields the screenshot, the post-JavaScript HTML, the final URL
 * after redirects, and a structured DOM observation. Previously a second function
 * (`captureHtml`, dead code) loaded the page again just to read its markup —
 * doubling the load on every monitored site for a signal nothing consumed.
 *
 * @param {string} url
 * @param {Object} [options]
 * @param {number} [options.width=1280]
 * @param {number} [options.height=720]
 * @param {number} [options.timeout=20000]
 * @param {boolean} [options.withDom=true] — set false to skip DOM extraction
 * @returns {Promise<{screenshot: Buffer, html: string|null, finalUrl: string|null, dom: Object|null}>}
 */
async function capturePage(url, options = {}) {
    const { width = 1280, height = 720, timeout = 20000, withDom = true } = options;

    const browser = await getBrowser();
    let page = null;
    activePages += 1;

    try {
        page = await browser.newPage();

        // Set viewport
        await page.setViewport({ width, height });

        // Block unnecessary resources to speed up capture
        // + SSRF: private-IP answers are aborted, navigations included
        await page.setRequestInterception(true);
        const parsedUrl = new URL(url);
        const targetHost = parsedUrl.hostname;

        page.on('request', async (req) => {
            // Puppeteer does not await this listener, and a rejection here is an
            // unhandled rejection — fatal on Node ≥ 22. Two ways it happens:
            // dnsResolve blowing up, and req.continue/req.abort on a request that
            // was already handled when the 20s deadline hit mid-navigation. The
            // page must degrade to "loads without one sub-resource", never take
            // the worker down.
            try {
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

                // SSRF on the navigation itself: resolve the target host here
                // and abort private answers, so a rebind between validation and
                // capture cannot steer Chromium into internal space.
                //
                // This deliberately REPLACES the old pinned-IP URL rewrite:
                // rewriting a navigation's hostname to a bare IP breaks TLS
                // (Chromium verifies the certificate against the IP — tested,
                // the navigation times out), so every HTTPS capture failed and
                // visual + content detection silently never ran. Node-side
                // checks (httpCheck/sslCheck) keep their lookup-based pinning,
                // where SNI survives. The residual window — a rebind to an
                // ATTACKER's public IP — is a site replacement, not an SSRF:
                // the detectors see exactly what a visitor would see.
                if (req.isNavigationRequest()) {
                    try {
                        const navUrl = new URL(reqUrlStr);
                        const navHost = navUrl.hostname;
                        if (net.isIP(navHost)) {
                            if (isBlockedIP(navHost)) {
                                log.warn({ url: reqUrlStr, ip: navHost }, 'Blocked navigation to internal IP');
                                req.abort();
                                return;
                            }
                        } else {
                            const ips = await dnsResolve(navHost);
                            if (ips.some(ip => isBlockedIP(ip))) {
                                log.warn({ url: reqUrlStr, host: navHost, ips }, 'Blocked navigation resolving to internal IP');
                                req.abort();
                                return;
                            }
                        }
                    } catch {
                        // Target DNS failure — let Chromium surface it through goto.
                    }
                }

                req.continue();
            } catch (reqErr) {
                // "Request is already handled" and friends — the navigation is
                // dying anyway; nothing actionable.
                log.debug({ err: reqErr, url: req.url() }, 'Request interception raced the navigation');
            }
        });

        // Navigate and wait for network idle. Exactly one navigation per capture.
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

        let html = null;
        let dom = null;
        let finalUrl = null;

        if (withDom) {
            // Content extraction must never cost us the screenshot: a page that
            // breaks the extractor should still produce a visual check.
            try {
                finalUrl = page.url();
                html = (await page.content()).slice(0, MAX_HTML_CHARS);
                dom = await page.evaluate(extractDomObservation, {
                    maxNodes: MAX_DOM_NODES,
                    maxItems: MAX_DOM_ITEMS,
                    maxTextChars: MAX_DOM_TEXT_CHARS
                });
            } catch (err) {
                log.warn({ err, url }, 'DOM extraction failed — continuing with screenshot only');
            }
        }

        return { screenshot, html, finalUrl, dom };
    } finally {
        // ── Critical: always close the page to prevent zombie processes ──
        if (page) {
            try {
                await page.close();
            } catch {
                // Page may already be closed
            }
        }

        activePages = Math.max(0, activePages - 1);
        capturesSinceLaunch += 1;
        if (capturesSinceLaunch >= BROWSER_RECYCLE_AFTER && activePages === 0) {
            log.info({ captures: capturesSinceLaunch }, 'Recycling browser instance');
            capturesSinceLaunch = 0;
            closeBrowser();
        }
    }
}

/**
 * Screenshot-only convenience wrapper, for callers with no interest in content.
 */
async function captureScreenshot(url, options = {}) {
    const { screenshot } = await capturePage(url, { ...options, withDom: false });
    return screenshot;
}



/**
 * Gracefully close the browser instance.
 * Call this on process shutdown.
 */
async function closeBrowser() {
    if (browserInstance) {
        const dying = browserInstance;
        // Null synchronously: a capture starting during close() must launch a
        // fresh browser, not race the dying one.
        browserInstance = null;
        try {
            await dying.close();
        } catch { /* cleanup */ }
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

module.exports = { capturePage, captureScreenshot, closeBrowser, getBrowser };
