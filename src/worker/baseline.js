'use strict';

// ============================================================================
// Baseline approval
// ----------------------------------------------------------------------------
// There are now two baselines — the perceptual hash of a screenshot and the
// content fingerprint of the post-JavaScript DOM — and they must always describe
// the same captured page state.
//
// If they drift, the product breaks in a specific and infuriating way: an operator
// accepts a change, and the very next check re-flags it because only one of the
// two references moved. So every path that moves a baseline goes through this one
// function, which captures once and writes both in a single UPDATE.
//
// `approveCurrentState` re-captures rather than replaying the state recorded on the
// incident. That means an operator approves the page as it is now, not as it was
// when flagged. The alternative — storing a fingerprint on the incident and
// promoting that — sounds more faithful but leaves the baseline describing a page
// that no longer exists, so the next check flags the difference anyway. Capturing
// now is the version that actually converges.
// ============================================================================

const { supabaseAdmin } = require('../config/supabase');
const { validateTargetUrl } = require('./ssrf');
const { capturePage } = require('./puppeteer');
const { computeHash } = require('../native/index');
const { decodePngToRgba } = require('./image');
const { fingerprint } = require('./content');
const { BUCKETS, baselinePath, uploadScreenshot } = require('../storage/screenshots');
const { logger } = require('../config/logger');

const log = logger.child({ component: 'baseline' });

const CAPTURE_WIDTH = 1280;
const CAPTURE_HEIGHT = 720;

/**
 * Capture a domain now and make it the reference for both detectors.
 *
 * @param {Object} args
 * @param {string} args.domainId
 * @param {string} args.workspaceId
 * @param {string} args.url
 * @param {string} [args.previousHash] — echoed back for the API response
 * @returns {Promise<{hash: string, screenshotPath: string|null, content: Object|null, evidenceError: string|null}>}
 * @throws when the URL fails SSRF validation or the page cannot be captured —
 *         callers must not record a baseline they could not actually take
 */
async function approveCurrentState({ domainId, workspaceId, url }) {
    // Re-validated on every approval: a domain's DNS can have moved to something
    // internal since it was added.
    await validateTargetUrl(url);

    const { screenshot, dom, finalUrl } = await capturePage(url, {
        width: CAPTURE_WIDTH,
        height: CAPTURE_HEIGHT
    });

    // Puppeteer returns PNG bytes; the hasher wants pixels. The decoded
    // dimensions are authoritative — the clip height follows the page.
    const { rgba, width, height } = await decodePngToRgba(screenshot);
    const hash = computeHash(rgba, width, height);

    // A page whose DOM extraction failed still gets a visual baseline. Recording
    // `null` content means the next check re-baselines the content side rather
    // than comparing against something half-built.
    const content = dom ? fingerprint(dom, { finalUrl }) : null;

    const path = baselinePath(workspaceId, domainId);
    const upload = await uploadScreenshot(BUCKETS.BASELINES, path, screenshot, { upsert: true });

    if (!upload.ok) {
        log.warn({ domainId, err: upload.error }, 'Baseline screenshot upload failed — hash still recorded');
    }

    const now = new Date().toISOString();

    // One UPDATE. Both references move together or neither does.
    const { error } = await supabaseAdmin
        .from('domains')
        .update({
            baseline_hash: hash,
            baseline_screenshot_path: upload.path,
            baseline_set_at: now,
            baseline_content: content,
            baseline_content_at: content ? now : null
        })
        .eq('id', domainId);

    if (error) throw error;

    log.info({
        domainId,
        hash,
        hasContent: !!content,
        signals: content ? Object.keys(content).length : 0
    }, 'Baseline approved (screenshot + content)');

    return {
        hash,
        screenshotPath: upload.path,
        content,
        setAt: now,
        evidenceError: upload.ok ? null : upload.error
    };
}

module.exports = { approveCurrentState, CAPTURE_WIDTH, CAPTURE_HEIGHT };
