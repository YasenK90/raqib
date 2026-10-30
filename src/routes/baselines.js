'use strict';

const express = require('express');
const { supabaseAdmin } = require('../config/supabase');
const { requireAuth, requireWorkspace, requireRole } = require('../middleware/auth');
const { rateLimiter } = require('../middleware/rateLimiter');
const { BUCKETS, signPath } = require('../storage/screenshots');
const { resolveOpenIncident } = require('../worker/incidents');
const { approveCurrentState } = require('../worker/baseline');
const { logger } = require('../config/logger');
const { t } = require('../i18n');
const redis = require('../config/redis');

const log = logger.child({ component: 'baselines' });
const router = express.Router();

// A reset runs a full page capture inside the API process — without a cooldown,
// an owner (or a compromised session) can hold concurrent Chromium pages against
// this container until the whole API starves. Same discipline as the manual
// check endpoint, fail closed when Redis is unavailable.
const RESET_COOLDOWN_S = parseInt(process.env.BASELINE_RESET_COOLDOWN_S, 10) || 60;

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
            .select('id, url, baseline_hash, baseline_screenshot_path, baseline_set_at, last_status, last_checked_at')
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
                // Signed on read: the bucket is private, so a stored URL would
                // 400 on fetch and a signed one cannot be stored (it expires).
                screenshot_url: await signPath(BUCKETS.BASELINES, domain.baseline_screenshot_path),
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

        // ── Per-domain cooldown — fail closed when Redis is down ────────
        const cooldownKey = `baseline-reset:${domain.id}`;
        try {
            const exists = await redis.set(cooldownKey, '1', 'EX', RESET_COOLDOWN_S, 'NX');
            if (!exists) {
                const ttl = await redis.ttl(cooldownKey);
                return res.status(429).json({
                    error: 'ResetCooldown',
                    message: t('errors.domains.cooldown', req.locale, { seconds: ttl }),
                    retry_after: ttl
                });
            }
        } catch (redisErr) {
            log.warn({ err: redisErr }, 'Redis unavailable for reset cooldown, failing closed');
            return res.status(503).json({
                error: 'ServiceUnavailable',
                message: t('errors.domains.serviceUnavailable', req.locale)
            });
        }

        // Capture once, and move BOTH the screenshot hash and the content
        // fingerprint from that single capture. Writing only one of them is how a
        // reset appears to work and then re-flags on the next check.
        log.info({ domainId, url: domain.url }, 'Approving current state as baseline');

        let approved;
        try {
            approved = await approveCurrentState({
                domainId,
                workspaceId: domain.workspace_id,
                url: domain.url
            });
        } catch (captureErr) {
            // SSRF rejection is a client-visible policy decision; everything else
            // is a capture failure.
            if (/blocked|private|loopback|link-local|resolve/i.test(captureErr.message || '')) {
                log.warn({ domainId, err: captureErr }, 'Baseline capture blocked by SSRF policy');
                return res.status(400).json({
                    error: 'UrlBlocked',
                    message: t('errors.domains.blockedTarget', req.locale)
                });
            }
            throw captureErr;
        }

        const { hash, screenshotPath, setAt: now, content } = approved;

        log.info({ domainId, hash, url: domain.url, userId: req.user.id }, 'Baseline reset');

        // Resetting the baseline is the other way an operator accepts a changed
        // page, so it must settle any open defacement too. There is exactly one
        // way for a baseline to change, so this and
        // POST /api/incidents/:id/resolve cannot disagree about state — and
        // without it the incident would sit open forever while the detector had
        // already stopped flagging the page.
        const closed = await resolveOpenIncident({
            domainId,
            type: 'defacement',
            resolution: 'accepted',
            force: true
        });

        if (closed.resolved) {
            log.info({ domainId, incidentId: closed.id, userId: req.user.id },
                'Open defacement resolved by baseline reset');
        }

        return res.status(200).json({
            success: true,
            resolved_incident_id: closed.id,
            baseline: {
                domain_id: domainId,
                url: domain.url,
                hash,
                screenshot_url: await signPath(BUCKETS.BASELINES, screenshotPath),
                set_at: now,
                content_captured: !!content,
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
