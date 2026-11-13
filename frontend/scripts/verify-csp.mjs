// ============================================================================
// CSP + bundle verification — a CI gate, not a one-off.
// ----------------------------------------------------------------------------
// Serves the built dist/ with the exact Content-Security-Policy nginx sends
// (kept in sync with frontend/nginx.conf — csp.test pins the API side, this
// pins the browser side), loads the public routes in headless Chromium, and
// fails on ANY securitypolicyviolation, page error, or console error.
//
// Also guards bundle sizes: the app chunk and the total asset weight creeping
// up silently is how a fast app becomes a slow one between releases.
//
// Env: CHROME_PATH — system Chromium executable. GitHub runners have
// google-chrome preinstalled; locally any Chromium-class binary works
// (CHROME_PATH=/opt/brave-bin/brave was used to author this).
// ============================================================================

import http from 'node:http';
import { readFile, stat, readdir } from 'node:fs/promises';
import { join, extname } from 'node:path';
import puppeteer from 'puppeteer';

const DIST = new URL('../dist', import.meta.url).pathname;
const PORT = Number(process.env.VERIFY_PORT) || 4173;
const MAX_APP_CHUNK = 200_000;   // bytes, minified — the app + catalogs
const MAX_TOTAL_JS = 1_700_000;  // bytes, all JS chunks (fonts excluded: the
                                 // woff+woff2 pairs dominate total size legitimately)

// Keep in sync with frontend/nginx.conf.
const CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; font-src 'self'; connect-src 'self' https://*.supabase.co wss://*.supabase.co; object-src 'none'; base-uri 'self'; frame-ancestors 'none'";

const ROUTES = ['/', '/login', '/signup'];

const MIME = {
    '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css',
    '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png',
};

// ── Bundle size guards ──────────────────────────────────────────────────────

async function checkBundleSizes() {
    const assets = join(DIST, 'assets');
    const files = await readdir(assets);
    let appChunk = 0;
    let totalJs = 0;

    for (const file of files) {
        if (!file.endsWith('.js')) continue;
        const st = await stat(join(assets, file));
        totalJs += st.size;
        // The app chunk: index-*.js is the entry (i18n catalogs + shell);
        // vendor/react/supabase chunks are excluded from this guard.
        if (/^index-[\w-]+\.js$/.test(file)) appChunk += st.size;
    }

    if (appChunk > MAX_APP_CHUNK) {
        throw new Error(`App chunk grew to ${(appChunk / 1024).toFixed(0)} KB (limit ${(MAX_APP_CHUNK / 1024).toFixed(0)} KB) — split or lazy-load before shipping.`);
    }
    if (totalJs > MAX_TOTAL_JS) {
        throw new Error(`Total JS grew to ${(totalJs / 1024 / 1024).toFixed(2)} MB (limit ${(MAX_TOTAL_JS / 1024 / 1024).toFixed(1)} MB) — audit new dependencies.`);
    }
    console.log(`bundle sizes OK: app chunk ${(appChunk / 1024).toFixed(0)} KB, JS total ${(totalJs / 1024 / 1024).toFixed(2)} MB`);
}

// ── Static server with the nginx CSP ────────────────────────────────────────

function serve() {
    const server = http.createServer(async (req, res) => {
        const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
        let file = join(DIST, path);
        try {
            const st = await stat(file);
            if (st.isDirectory()) file = join(file, 'index.html');
        } catch {
            file = join(DIST, 'index.html'); // SPA fallback
        }
        try {
            const data = await readFile(file);
            res.writeHead(200, {
                'Content-Type': MIME[extname(file)] || 'application/octet-stream',
                'Content-Security-Policy': CSP,
            });
            res.end(data);
        } catch {
            res.writeHead(404);
            res.end('missing');
        }
    });
    return new Promise((resolve) => server.listen(PORT, '127.0.0.1', () => resolve(server)));
}

// ── Browser pass ────────────────────────────────────────────────────────────

async function verifyRoutes(server) {
    const launchOptions = { headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] };
    if (process.env.CHROME_PATH) launchOptions.executablePath = process.env.CHROME_PATH;
    const browser = await puppeteer.launch(launchOptions);

    const problems = [];
    const page = await browser.newPage();
    await page.evaluateOnNewDocument(() => {
        document.addEventListener('securitypolicyviolation', (e) => {
            window.__cspViolations = window.__cspViolations || [];
            window.__cspViolations.push(`${e.violatedDirective} blocked ${String(e.blockedURL).slice(0, 80)}`);
        });
    });
    page.on('pageerror', (err) => problems.push(`PAGEERROR: ${err.message.slice(0, 140)}`));
    page.on('console', (msg) => {
        if (msg.type() === 'error') problems.push(`CONSOLE: ${msg.text().slice(0, 160)}`);
    });

    try {
        for (const route of ROUTES) {
            await page.goto(`http://127.0.0.1:${PORT}${route}`, { waitUntil: 'networkidle0', timeout: 30000 });
            await new Promise((r) => setTimeout(r, 1000));
            const result = await page.evaluate(() => ({
                painted: (document.querySelector('#root')?.children.length || 0) > 0,
                violations: window.__cspViolations || [],
            }));
            if (!result.painted) problems.push(`ROUTE ${route}: did not paint`);
            for (const v of result.violations) problems.push(`CSP: ${v}`);
            console.log(`route ${route}: painted=${result.painted} violations=${result.violations.length}`);
        }
    } finally {
        await browser.close();
    }
    return problems;
}

try {
    await checkBundleSizes();
    const server = await serve();
    const problems = await verifyRoutes(server);
    server.close();

    if (problems.length > 0) {
        console.error('VERIFICATION FAILED:');
        for (const p of problems) console.error('  ' + p);
        process.exit(1);
    }
    console.log('CSP + bundle verification passed');
} catch (err) {
    console.error(err.message || err);
    process.exit(1);
}
