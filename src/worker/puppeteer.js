'use strict';

const puppeteer = require('puppeteer');
const { logger } = require('../config/logger');

const log = logger.child({ component: 'puppeteer' });

let browserInstance = null;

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
            '--single-process',                // Reduces memory footprint
            '--disable-web-security',          // Not needed — we're screenshotting, not interacting
            '--mute-audio'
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
 * @returns {Promise<Buffer>} PNG screenshot buffer
 */
async function captureScreenshot(url, options = {}) {
    const { width = 1280, height = 720, timeout = 20000 } = options;

    const browser = await getBrowser();
    let page = null;

    try {
        page = await browser.newPage();

        // Set viewport
        await page.setViewport({ width, height });

        // Block unnecessary resources to speed up capture
        await page.setRequestInterception(true);
        page.on('request', (req) => {
            const type = req.resourceType();
            if (['media', 'font', 'websocket'].includes(type)) {
                req.abort();
            } else {
                req.continue();
            }
        });

        // Navigate and wait for network idle
        await page.goto(url, {
            waitUntil: 'networkidle2',
            timeout
        });

        // Small delay for late-rendering JS
        await page.evaluate(() => new Promise(r => setTimeout(r, 1000)));

        // Capture screenshot as PNG buffer
        const screenshot = await page.screenshot({
            type: 'png',
            fullPage: true,
            encoding: 'binary'
        });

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
 * @param {string} url
 * @returns {Promise<string>} Page HTML
 */
async function captureHtml(url) {
    const browser = await getBrowser();
    let page = null;

    try {
        page = await browser.newPage();
        await page.goto(url, { waitUntil: 'networkidle2', timeout: 20000 });
        const html = await page.content();
        return html;
    } finally {
        if (page) {
            try { await page.close(); } catch (_) { /* cleanup */ }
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
        } catch (_) { /* cleanup */ }
        browserInstance = null;
    }
}

// Cleanup on process exit
process.on('SIGINT', closeBrowser);
process.on('SIGTERM', closeBrowser);
process.on('exit', () => {
    if (browserInstance) {
        try { browserInstance.close(); } catch (_) { /* cleanup */ }
    }
});

module.exports = { captureScreenshot, captureHtml, closeBrowser, getBrowser };
