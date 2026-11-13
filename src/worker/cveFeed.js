'use strict';

// ============================================================================
// CVE feed — CISA KEV ingestion + the in-memory advisory cache
// ----------------------------------------------------------------------------
// The noise policy in one place: incidents fire only for CISA's Known
// Exploited Vulnerabilities catalog — actively exploited in the wild,
// ~1,300 entries, near-zero noise. The feed is a free JSON download (no key,
// idempotent upserts, daily).
//
// KEV carries no version ranges, so each entry is enriched from the NVD
// detail API (free, unauthenticated tier: 5 requests / 30s) — the CPE
// configurations carry the version ranges the matcher needs. New KEV
// entries arrive at ~0–3/day, so the enrichment pacing is irrelevant.
// Entries whose enrichment failed stay product-only (matcher treats them as
// versionless KEV matches — actively exploited beats "maybe the version is
// fine").
//
// The in-memory cache below is what the per-check matcher reads: one
// snapshot, refreshed hourly, so matching never hits the database per check.
// Losing it costs one refresh cycle.
// ============================================================================

const cron = require('node-cron');
const axios = require('axios');
const { supabaseAdmin } = require('../config/supabase');
const { logger } = require('../config/logger');

const log = logger.child({ component: 'cve-feed' });

const KEV_URL = process.env.KEV_FEED_URL || 'https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json';
const NVD_DETAIL_URL = process.env.NVD_API_URL || 'https://services.nvd.nist.gov/rest/json/cves/2.0';
const NVD_PACE_MS = 6500; // unauthenticated tier: 5 requests / 30s
const BATCH = 200;

const advisoriesCache = new Map(); // cve_id → advisory row
let cacheLoadedAt = 0;

/** Normalise a vendor/product pair into the matcher's product vocabulary. */
function productName(vendorProject, product) {
    const raw = `${vendorProject || ''} ${product || ''}`.trim().toLowerCase();
    if (raw.includes('wordpress')) return 'wordpress';
    if (raw.includes('woocommerce')) return 'woocommerce';
    if (raw.includes('drupal')) return 'drupal';
    if (raw.includes('joomla')) return 'joomla';
    if (raw.includes('nginx')) return 'nginx';
    if (raw.includes('apache http server') || raw === 'apache') return 'apache';
    if (raw.includes('php')) return 'php';
    // Plugin products arrive as "WP plugin <slug>" in several feeds.
    const wpPlugin = /(?:wp|wordpress)\s*plugin\s*[:-]?\s*(.+)$/.exec(raw);
    if (wpPlugin) return wpPlugin[1].trim().replace(/\s+/g, '-');
    return raw.replace(/\s+/g, '-');
}

/** Map an NVD CPE (cpe:2.3:a:vendor:product:version...) to our product name. */
function cpeProduct(cpe) {
    const parts = String(cpe || '').split(':');
    const product = (parts[4] || '').toLowerCase();
    const vendor = (parts[3] || '').toLowerCase();
    if (vendor.includes('wordpress') || product === 'wordpress') return 'wordpress';
    if (vendor.includes('woocommerce') || product.includes('woocommerce')) return 'woocommerce';
    if (product === 'nginx') return 'nginx';
    if (product === 'apache_http_server') return 'apache';
    if (vendor === 'php' || product === 'php') return 'php';
    return product;
}

/**
 * Enrich one KEV advisory with NVD version ranges.
 *
 * @param {Object} row — the advisory row already shaped for upsert
 * @returns {Promise<Object>} the row, products filled when NVD answered
 */
async function enrichFromNvd(row) {
    try {
        const { data } = await axios.get(NVD_DETAIL_URL, {
            params: { cveId: row.cve_id },
            timeout: 15000,
        });
        const cve = data?.vulnerabilities?.[0]?.cve;
        if (!cve) return row;
        const products = [];
        for (const config of cve.configurations || []) {
            for (const node of config.nodes || []) {
                for (const cpeMatch of node.cpeMatch || []) {
                    const cpe = cpeMatch.criteria || '';
                    if (!cpe.startsWith('cpe:2.3:a:')) continue; // applications only
                    const product = cpeProduct(cpe);
                    if (!product || product === 'operating_system') continue;
                    products.push({
                        product,
                        versionIntroduced: cpeMatch.versionStartIncluding
                            || cpeMatch.versionStartExcluding || null,
                        versionFixed: cpeMatch.versionEndExcluding
                            || cpeMatch.versionEndIncluding || null,
                        cpe,
                    });
                }
            }
        }
        if (products.length > 0) row.products = products;
        row.cvss = row.cvss
            ?? cve.metrics?.cvssMetricV31?.[0]?.cvssData?.baseScore
            ?? cve.metrics?.cvssMetricV30?.[0]?.cvssData?.baseScore
            ?? null;
    } catch (err) {
        log.warn({ err, cve_id: row.cve_id }, 'NVD enrichment failed — product-only KEV match');
    }
    return row;
}

/**
 * One feed poll: download KEV, upsert advisories, enrich the new ones.
 *
 * @param {Date} [now] — injectable for tests
 * @returns {Promise<{ upserted: number, skipped: boolean }>}
 */
async function pollKevFeed(now = new Date()) {
    const { data: feed } = await axios.get(KEV_URL, { timeout: 30000 });
    const vulnerabilities = feed?.vulnerabilities || [];
    if (vulnerabilities.length === 0) {
        log.warn('KEV feed answered with zero entries — skipping upsert');
        return { upserted: 0, skipped: true };
    }

    const existing = new Set((await supabaseAdmin.from('advisories').select('cve_id')).data?.map(r => r.cve_id) || []);
    const fresh = vulnerabilities.filter(v => !existing.has(v.cveID));

    // New entries only: an idempotent upsert of the whole catalog every day
    // would rewrite 1,300 rows for nothing.
    let upserted = 0;
    for (const [index, v] of fresh.entries()) {
        if (index > 0 && index % 5 === 0) await new Promise(r => setTimeout(r, NVD_PACE_MS));
        const row = {
            cve_id: v.cveID,
            title: v.vulnerabilityName || null,
            cvss: v.cvss ? parseFloat(v.cvss) : null,
            kev: true,
            products: [{ product: productName(v.vendorProject, v.product) }],
            source: 'kev',
            published_at: v.dateAdded ? new Date(v.dateAdded).toISOString() : now.toISOString(),
            updated_at: now.toISOString(),
        };
        const enriched = await enrichFromNvd(row);
        const { error } = await supabaseAdmin
            .from('advisories')
            .upsert(enriched, { onConflict: 'cve_id' });
        if (error) {
            log.error({ err: error, cve_id: row.cve_id }, 'Advisory upsert failed');
            continue;
        }
        upserted += 1;
        advisoriesCache.set(row.cve_id, enriched);
    }

    // Prune entries CISA removed (de-listed = no longer considered exploited).
    const kevIds = new Set(vulnerabilities.map(v => v.cveID));
    for (const [cveId, row] of advisoriesCache.entries()) {
        if (row.source === 'kev' && !kevIds.has(cveId)) {
            await supabaseAdmin.from('advisories').update({ kev: false, updated_at: now.toISOString() })
                .eq('cve_id', cveId);
            advisoriesCache.delete(cveId);
        }
    }

    log.info({ feedEntries: vulnerabilities.length, upserted, cacheSize: advisoriesCache.size }, 'KEV feed polled');
    return { upserted, skipped: false };
}

/** The matcher's snapshot. First call loads; hourly re-loads after that. */
async function getAdvisories() {
    const stale = Date.now() - cacheLoadedAt > 60 * 60 * 1000;
    if (cacheLoadedAt === 0 || stale) {
        const { data, error } = await supabaseAdmin
            .from('advisories')
            .select('cve_id, title, cvss, kev, products')
            .eq('kev', true)
            .limit(5000);
        if (error) {
            log.warn({ err: error }, 'Advisory cache load failed — matcher runs on the stale cache');
        } else {
            advisoriesCache.clear();
            for (const row of data || []) advisoriesCache.set(row.cve_id, row);
            cacheLoadedAt = Date.now();
            log.info({ count: advisoriesCache.size }, 'Advisory cache loaded');
        }
    }
    return [...advisoriesCache.values()];
}

/** Warm the cache + one poll at boot (best-effort — never blocks startup). */
function startCveFeedCron() {
    if (process.env.CVE_FEED_ENABLED === 'false') {
        log.info('CVE feed disabled by env');
        return;
    }
    (async () => {
        try {
            await pollKevFeed();
            await getAdvisories();
        } catch (err) {
            log.warn({ err }, 'Boot-time KEV poll failed — next cron cycle retries');
        }
    })();

    cron.schedule(process.env.CVE_FEED_CRON || '0 5 * * *', async () => {
        try {
            await pollKevFeed();
        } catch (err) {
            log.error({ err }, 'KEV feed poll failed');
        }
    }, { timezone: 'Asia/Dubai' });

    log.info({ kevUrl: KEV_URL }, 'CVE feed cron started');
}

/** Test seam: drop every cached advisory. */
function _resetCache() {
    advisoriesCache.clear();
    cacheLoadedAt = 0;
}

module.exports = { pollKevFeed, getAdvisories, startCveFeedCron, productName, cpeProduct, _resetCache, _advisoriesCache: advisoriesCache };
