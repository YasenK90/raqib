'use strict';

const express = require('express');
const { supabaseAdmin } = require('../config/supabase');
const { requireAuth, requireWorkspace, requireRole } = require('../middleware/auth');
const { rateLimiter } = require('../middleware/rateLimiter');
const { validateTargetUrl } = require('../worker/ssrf');
const { captureScreenshot } = require('../worker/puppeteer');
const { computeHash } = require('../native/index');
const { logger } = require('../config/logger');
const { t } = require('../i18n');

const log = logger.child({ component: 'baselines' });
const router = express.Router();

router.use(requireAuth);
router.use(requireWorkspace);
router.use(rateLimiter('standard'));

// ============================================================================
// GET /api/baselines/:domainId — View current baseline for a domain
// ============================================================================
router.get('/:domainId', async (req, res) => {
    try {
        const { domainId } = req.params;

        const { data: domain, error } = await supabaseAdmin
            .from('domains')
            .select('id, url, baseline_hash, baseline_screenshot_url, baseline_set_at, last_status, last_checked_at')
            .eq('id', domainId)
            .eq('workspace_id', req.workspace.id)
            .single();

        if (error || !domain) {
            return res.status(404).json({
                error: 'DomainNotFound',
                message: t('errors.domains.notFound', req.locale)
            });
        }

        return res.status(200).json({
            success: true,
            baseline: {
                domain_id: domain.id,
                url: domain.url,
                hash: domain.baseline_hash,
                screenshot_url: domain.baseline_screenshot_url,
                set_at: domain.baseline_set_at,
                last_status: domain.last_status,
                last_checked_at: domain.last_checked_at,
                has_baseline: !!domain.baseline_hash
            }
        });
    } catch (err) {
        log.error({ err, domainId: req.params.domainId }, 'Get baseline error');
        return res.status(500).json({
            error: 'BaselineFetchFailed',
            message: t('errors.baselines.fetchFailed', req.locale)
        });
    }
});

// ============================================================================
// POST /api/baselines/:domainId/reset — Capture a fresh baseline now
// Requires owner or admin role.
// ============================================================================
router.post('/:domainId/reset', requireRole('owner', 'admin'), async (req, res) => {
    try {
        const { domainId } = req.params;

        // Fetch domain and verify workspace ownership
        const { data: domain, error: fetchErr } = await supabaseAdmin
            .from('domains')
            .select('id, url, workspace_id, baseline_hash')
            .eq('id', domainId)
            .eq('workspace_id', req.workspace.id)
            .single();

        if (fetchErr || !domain) {
            return res.status(404).json({
                error: 'DomainNotFound',
                message: t('errors.domains.notFound', req.locale)
            });
        }

        // SSRF guard
        try {
            await validateTargetUrl(domain.url);
        } catch (ssrfErr) {
            return res.status(400).json({ error: `URL blocked by security policy: ${ssrfErr.message}` });
        }

        // Capture fresh screenshot
        log.info({ domainId, url: domain.url }, 'Capturing baseline screenshot');
        const screenshot = await captureScreenshot(domain.url);
        const hash = computeHash(screenshot, 1280, 720);

        // Upload screenshot to Supabase Storage
        const filename = `baselines/${domain.workspace_id}/${domainId}/${Date.now()}.png`;
        let screenshotUrl = null;

        const { error: uploadErr } = await supabaseAdmin
            .storage
            .from('screenshots')
            .upload(filename, screenshot, { contentType: 'image/png', upsert: true });

        if (!uploadErr) {
            const { data: urlData } = supabaseAdmin
                .storage
                .from('screenshots')
                .getPublicUrl(filename);
            screenshotUrl = urlData?.publicUrl || null;
        } else {
            log.warn({ err: uploadErr, domainId }, 'Baseline screenshot upload failed, continuing without URL');
        }

        // Update domain with new baseline
        const now = new Date().toISOString();
        const { error: updateErr } = await supabaseAdmin
            .from('domains')
            .update({
                baseline_hash: hash,
                baseline_screenshot_url: screenshotUrl,
                baseline_set_at: now
            })
            .eq('id', domainId);

        if (updateErr) {
            throw updateErr;
        }

        log.info({ domainId, hash, url: domain.url, userId: req.user.id }, 'Baseline reset');

        return res.status(200).json({
            success: true,
            baseline: {
                domain_id: domainId,
                url: domain.url,
                hash,
                screenshot_url: screenshotUrl,
                set_at: now,
                previous_hash: domain.baseline_hash
            }
        });
    } catch (err) {
        log.error({ err, domainId: req.params.domainId }, 'Reset baseline error');
        return res.status(500).json({
            error: 'BaselineResetFailed',
            message: t('errors.baselines.resetFailed', req.locale)
        });
    }
});

module.exports = router;
