'use strict';

const express = require('express');
const { supabaseAdmin } = require('../config/supabase');
const { requireAuth, requireWorkspace } = require('../middleware/auth');
const { rateLimiter } = require('../middleware/rateLimiter');
const { getPlan } = require('../config/plans');
const { validateTargetUrl } = require('../worker/ssrf');
const { domainCheckQueue } = require('../worker/queue');
const { logger } = require('../config/logger');
const { t } = require('../i18n');
const redis = require('../config/redis');
const { BUCKETS, signPath, signPaths } = require('../storage/screenshots');
const { validateAlertPrefs } = require('../alerts/prefsValidation');

const log = logger.child({ component: 'domains' });
const router = express.Router();

/**
 * Swap each incident's stored `screenshot_path` for a freshly signed URL, in one
 * batched signing call. The response field keeps the name `screenshot_url`, so
 * `DomainDetail.jsx` is unaffected — only what is stored changed.
 */
async function signIncidentScreenshots(incidents) {
    const rows = incidents || [];
    if (rows.length === 0) return [];

    const signed = await signPaths(BUCKETS.INCIDENTS, rows.map(i => i.screenshot_path));

    return rows.map(({ screenshot_path, ...incident }) => ({
        ...incident,
        screenshot_url: screenshot_path ? (signed[screenshot_path] || null) : null
    }));
}

// All domain routes require authentication + workspace + standard rate-limiting
router.use(requireAuth);
router.use(requireWorkspace);
router.use(rateLimiter('standard'));

// ============================================================================
// GET /api/domains — List domains for the workspace (paginated)
// ============================================================================
router.get('/', async (req, res) => {
    try {
        const page = Math.max(1, Math.min(10000, parseInt(req.query.page, 10) || 1));
        const limit = Math.max(1, Math.min(100, parseInt(req.query.limit, 10) || 50));
        const offset = (page - 1) * limit;

        const { data, error, count } = await req.userClient
            .from('domains')
            .select(`
                id,
                url,
                is_active,
                last_checked_at,
                last_status,
                ssl_expiry_at,
                baseline_hash,
                baseline_set_at,
                consecutive_failures,
                created_at,
                group:groups ( id, name )
            `, { count: 'exact' })
            .order('created_at', { ascending: false })
            .range(offset, offset + limit - 1);

        if (error) throw error;

        return res.status(200).json({
            success: true,
            domains: data || [],
            pagination: {
                page,
                limit,
                total: count || 0,
                totalPages: Math.ceil((count || 0) / limit)
            }
        });
    } catch (err) {
        log.error({ err }, 'List error');
        return res.status(500).json({
            error: 'DomainsFetchFailed',
            message: t('errors.domains.fetchFailed', req.locale)
        });
    }
});

// ============================================================================
// GET /api/domains/:id — Get a single domain with recent incidents
// ============================================================================
router.get('/:id', async (req, res) => {
    try {
        const { id } = req.params;

        const { data: domain, error } = await req.userClient
            .from('domains')
            .select(`
                *,
                group:groups ( id, name, contact_email ),
                incidents:incident_logs (
                    id, type, severity, status, resolution, occurrence_count,
                    last_seen_at, details, screenshot_path, resolved_at,
                    acknowledged_at, created_at
                )
            `)
            .eq('id', id)
            .order('created_at', { referencedTable: 'incident_logs', ascending: false })
            .limit(20, { referencedTable: 'incident_logs' })
            .single();

        if (error || !domain) {
            return res.status(404).json({
                error: 'DomainNotFound',
                message: t('errors.domains.notFound', req.locale)
            });
        }

        // Signed on read for both the baseline and each incident — the buckets
        // are private and a signed URL expires, so neither can be stored.
        const { baseline_screenshot_path, incidents, ...rest } = domain;
        const [baselineUrl, signedIncidents] = await Promise.all([
            signPath(BUCKETS.BASELINES, baseline_screenshot_path),
            signIncidentScreenshots(incidents)
        ]);

        return res.status(200).json({
            success: true,
            domain: {
                ...rest,
                baseline_screenshot_url: baselineUrl,
                incidents: signedIncidents
            }
        });
    } catch (err) {
        log.error({ err }, 'Get error');
        return res.status(500).json({
            error: 'DomainFetchFailed',
            message: t('errors.domains.fetchOneFailed', req.locale)
        });
    }
});

// ============================================================================
// POST /api/domains — Add a new domain to monitor
// ============================================================================
router.post('/', async (req, res) => {
    try {
        const { group_id, url } = req.body;

        if (!url) {
            return res.status(400).json({
                error: 'UrlRequired',
                message: t('errors.domains.urlRequired', req.locale)
            });
        }

        // Validate URL format
        try {
            const parsed = new URL(url);
            if (!['http:', 'https:'].includes(parsed.protocol)) {
                return res.status(400).json({
                    error: 'SchemeNotAllowed',
                    message: t('errors.domains.schemeNotAllowed', req.locale)
                });
            }
        } catch {
            return res.status(400).json({
                error: 'InvalidUrl',
                message: t('errors.domains.invalidUrl', req.locale)
            });
        }

        const workspace = req.workspace;

        // Gate: reject if subscription is past_due or canceled
        if (['past_due', 'canceled'].includes(workspace.subscription_status)) {
            return res.status(403).json({
                error: 'SubscriptionInactive',
                message: t('errors.domains.subscriptionInactive', req.locale)
            });
        }

        // Check domain limit
        const { count, error: countErr } = await req.userClient
            .from('domains')
            .select('id', { count: 'exact', head: true })
            .eq('workspace_id', workspace.id);

        if (!countErr && count >= workspace.max_domains) {
            return res.status(403).json({
                error: `Domain limit reached (${workspace.max_domains}). Upgrade your plan.`
            });
        }

        // SSRF validation before insert
        try {
            await validateTargetUrl(url);
        } catch (ssrfErr) {
            return res.status(400).json({ error: `URL blocked by security policy: ${ssrfErr.message}` });
        }

        // Insert domain (RLS ensures workspace_id matches)
        const { data: domain, error: insertErr } = await req.userClient
            .from('domains')
            .insert({
                group_id: group_id || null,
                workspace_id: workspace.id,
                url: url.replace(/\/+$/, ''),    // strip trailing slashes
                is_active: true
            })
            .select()
            .single();

        if (insertErr) {
            if (insertErr.code === '23505') {    // unique violation
                return res.status(409).json({
                    error: 'DomainAlreadyExists',
                    message: t('errors.domains.alreadyExists', req.locale)
                });
            }
            throw insertErr;
        }

        return res.status(201).json({ success: true, domain });
    } catch (err) {
        log.error({ err }, 'Create error');
        return res.status(500).json({
            error: 'DomainCreateFailed',
            message: t('errors.domains.createFailed', req.locale)
        });
    }
});

// ============================================================================
// PATCH /api/domains/:id — Update domain settings
// ============================================================================
router.patch('/:id', async (req, res) => {
    try {
        const { id } = req.params;
        const allowedFields = ['is_active', 'check_interval', 'url', 'group_id'];
        const updates = {};

        for (const field of allowedFields) {
            if (req.body[field] !== undefined) {
                updates[field] = req.body[field];
            }
        }

        // Per-domain alert overrides. Validated rather than passed through: the
        // column is JSONB, so a typo like `whatsap: false` would save cleanly and
        // then silently do nothing until an incident revealed it.
        if (req.body.alert_prefs !== undefined) {
            const check = validateAlertPrefs(req.body.alert_prefs);
            if (!check.ok) {
                return res.status(400).json({ error: 'InvalidAlertPrefs', message: check.error });
            }
            updates.alert_prefs = check.value;
        }

        if (Object.keys(updates).length === 0) {
            return res.status(400).json({
                error: 'NoFieldsToUpdate',
                message: t('errors.domains.noFieldsToUpdate', req.locale)
            });
        }

        // SSRF validation when URL is being changed
        if (updates.url !== undefined) {
            try {
                const parsed = new URL(updates.url);
                if (!['http:', 'https:'].includes(parsed.protocol)) {
                    return res.status(400).json({
                    error: 'SchemeNotAllowed',
                    message: t('errors.domains.schemeNotAllowed', req.locale)
                });
                }
                updates.url = updates.url.replace(/\/+$/, '');
                await validateTargetUrl(updates.url);
            } catch (err) {
                return res.status(400).json({ error: `Invalid URL: ${err.message}` });
            }
        }

        // Type-check and sanitize check_interval
        if (updates.check_interval !== undefined) {
            const interval = Number(updates.check_interval);
            if (!Number.isFinite(interval) || !Number.isInteger(interval) || interval < 30 || interval > 86400) {
                return res.status(400).json({
                    error: 'InvalidCheckInterval',
                    message: t('errors.domains.invalidInterval', req.locale)
                });
            }
            updates.check_interval = interval;
            const { data: membership } = await supabaseAdmin
                .from('memberships')
                .select('workspace:workspaces(plan_tier)')
                .eq('user_id', req.user.id)
                .limit(1)
                .single();

            if (membership?.workspace) {
                const plan = getPlan(membership.workspace.plan_tier);
                if (plan && updates.check_interval < plan.min_check_interval) {
                    return res.status(400).json({
                        error: `Minimum check interval for your plan is ${plan.min_check_interval}s.`
                    });
                }
            }
        }

        const { data: domain, error } = await req.userClient
            .from('domains')
            .update(updates)
            .eq('id', id)
            .select()
            .single();

        if (error || !domain) {
            return res.status(404).json({
                error: 'DomainNotFound',
                message: t('errors.domains.notFound', req.locale)
            });
        }

        return res.status(200).json({ success: true, domain });
    } catch (err) {
        log.error({ err }, 'Update error');
        return res.status(500).json({
            error: 'DomainUpdateFailed',
            message: t('errors.domains.updateFailed', req.locale)
        });
    }
});

// ============================================================================
// DELETE /api/domains/:id — Remove a domain
// ============================================================================
router.delete('/:id', async (req, res) => {
    try {
        const { id } = req.params;

        const { error } = await req.userClient
            .from('domains')
            .delete()
            .eq('id', id);

        if (error) throw error;

        return res.status(200).json({ success: true, message: t('messages.domains.removed', req.locale) });
    } catch (err) {
        log.error({ err }, 'Delete error');
        return res.status(500).json({
            error: 'DomainDeleteFailed',
            message: t('errors.domains.deleteFailed', req.locale)
        });
    }
});

// ============================================================================
// POST /api/domains/:id/check — Trigger an immediate on-demand check
// ============================================================================
const MANUAL_CHECK_COOLDOWN_S = 60;           // 1 minute between manual checks per domain
const WORKSPACE_MANUAL_CHECK_LIMIT = 10;      // Max 10 manual checks per workspace per 5 min
const WORKSPACE_MANUAL_CHECK_WINDOW_S = 300;  // 5-minute sliding window
const MAX_QUEUE_SIZE = 500;                   // Hard cap on pending jobs in the queue

router.post('/:id/check', rateLimiter('strict'), async (req, res) => {
    try {
        const { id } = req.params;

        // Fetch domain via RLS-scoped client (proves workspace ownership)
        const { data: domain, error: fetchErr } = await req.userClient
            .from('domains')
            .select('id, url, workspace_id, baseline_hash, consecutive_failures, is_active')
            .eq('id', id)
            .single();

        if (fetchErr || !domain) {
            return res.status(404).json({
                error: 'DomainNotFound',
                message: t('errors.domains.notFound', req.locale)
            });
        }

        if (!domain.is_active) {
            return res.status(400).json({
                error: 'DomainPaused',
                message: t('errors.domains.paused', req.locale)
            });
        }

        // ── Queue size cap — prevent BullMQ flooding ────────────────────
        try {
            const queueSize = await domainCheckQueue.getJobCountByTypes('waiting', 'delayed', 'active');
            if (queueSize >= MAX_QUEUE_SIZE) {
                log.warn({ queueSize }, 'Queue full, rejecting manual check');
                return res.status(503).json({
                    error: 'QueueBusy',
                    message: t('errors.domains.queueBusy', req.locale),
                    retry_after: 60
                });
            }
        } catch (queueErr) {
            // If we can't check queue size, fail closed
            log.error({ err: queueErr }, 'Queue size check failed, rejecting request');
            return res.status(503).json({
                error: 'ServiceUnavailable',
                message: t('errors.domains.serviceUnavailable', req.locale)
            });
        }

        // ── Per-domain cooldown — fail closed when Redis is down ────────
        const cooldownKey = `manual-check:${domain.id}`;
        try {
            const exists = await redis.set(cooldownKey, '1', 'EX', MANUAL_CHECK_COOLDOWN_S, 'NX');
            if (!exists) {
                const ttl = await redis.ttl(cooldownKey);
                return res.status(429).json({
                    error: `Please wait ${ttl}s before triggering another check for this domain.`,
                    retry_after: ttl
                });
            }
        } catch (redisErr) {
            log.warn({ err: redisErr }, 'Redis unavailable for cooldown check, failing closed');
            return res.status(503).json({
                error: 'ServiceUnavailable',
                message: t('errors.domains.serviceUnavailable', req.locale)
            });
        }

        // ── Per-workspace throttle — max N manual checks per window ─────
        const wsThrottleKey = `manual-check-ws:${domain.workspace_id}`;
        try {
            const count = await redis.incr(wsThrottleKey);
            if (count === 1) {
                await redis.expire(wsThrottleKey, WORKSPACE_MANUAL_CHECK_WINDOW_S);
            }
            if (count > WORKSPACE_MANUAL_CHECK_LIMIT) {
                const ttl = await redis.ttl(wsThrottleKey);
                return res.status(429).json({
                    error: `Workspace manual check limit reached (${WORKSPACE_MANUAL_CHECK_LIMIT} per ${WORKSPACE_MANUAL_CHECK_WINDOW_S / 60} min). Retry after ${ttl}s.`,
                    retry_after: ttl
                });
            }
        } catch (redisErr) {
            log.warn({ err: redisErr }, 'Redis unavailable for workspace throttle, failing closed');
            return res.status(503).json({
                error: 'ServiceUnavailable',
                message: t('errors.domains.serviceUnavailable', req.locale)
            });
        }

        // SSRF validation before enqueuing
        try {
            await validateTargetUrl(domain.url);
        } catch (ssrfErr) {
            return res.status(400).json({ error: `URL blocked by security policy: ${ssrfErr.message}` });
        }

        // Push high-priority job to BullMQ
        const now = Date.now();
        const job = await domainCheckQueue.add(
            'check',
            {
                domainId: domain.id,
                url: domain.url,
                workspaceId: domain.workspace_id,
                baselineHash: domain.baseline_hash,
                consecutiveFailures: domain.consecutive_failures || 0,
                manual: true
            },
            {
                jobId: `manual-${domain.id}-${now}`,
                priority: 1
            }
        );

        log.info({ domainId: domain.id, jobId: job.id, url: domain.url }, 'Manual check enqueued');

        return res.status(202).json({
            success: true,
            job_id: job.id,
            message: t('messages.domains.checkEnqueued', req.locale)
        });
    } catch (err) {
        log.error({ err, domainId: req.params.id }, 'Manual check error');
        return res.status(500).json({
            error: 'DomainCheckFailed',
            message: t('errors.domains.checkFailed', req.locale)
        });
    }
});

// ============================================================================
// GET /api/domains/:id/uptime — 30-day daily uptime history
// ============================================================================
router.get('/:id/uptime', async (req, res) => {
    try {
        const { id } = req.params;

        // Verify domain exists and belongs to user's workspace (RLS)
        const { data: domain, error: domainErr } = await req.userClient
            .from('domains')
            .select('id')
            .eq('id', id)
            .single();

        if (domainErr || !domain) {
            return res.status(404).json({
                error: 'DomainNotFound',
                message: t('errors.domains.notFound', req.locale)
            });
        }

        // Fetch downtime incidents for the last 30 days
        const since = new Date();
        since.setDate(since.getDate() - 30);

        const { data: incidents, error: incErr } = await req.userClient
            .from('incident_logs')
            .select('type, created_at, resolved_at')
            .eq('domain_id', id)
            .eq('type', 'downtime')
            .gte('created_at', since.toISOString())
            .order('created_at', { ascending: true });

        if (incErr) throw incErr;

        // Build a map of day → total downtime minutes
        const MINUTES_PER_DAY = 1440;
        const now = new Date();
        const downtimeByDay = {};

        for (const inc of incidents || []) {
            const start = new Date(inc.created_at);
            const end = inc.resolved_at ? new Date(inc.resolved_at) : now;

            // Walk through each day the incident spans
            let cursor = new Date(start);
            while (cursor < end) {
                const dayKey = cursor.toISOString().slice(0, 10);
                const dayStart = new Date(dayKey + 'T00:00:00Z');
                const dayEnd = new Date(dayStart);
                dayEnd.setUTCDate(dayEnd.getUTCDate() + 1);

                const overlapStart = Math.max(start.getTime(), dayStart.getTime());
                const overlapEnd = Math.min(end.getTime(), dayEnd.getTime());
                const minutes = Math.max(0, (overlapEnd - overlapStart) / 60000);

                downtimeByDay[dayKey] = (downtimeByDay[dayKey] || 0) + minutes;

                cursor = dayEnd;
            }
        }

        // Generate 30 data points
        const days = [];
        for (let i = 29; i >= 0; i--) {
            const d = new Date();
            d.setDate(d.getDate() - i);
            const key = d.toISOString().slice(0, 10);
            const downMinutes = Math.min(downtimeByDay[key] || 0, MINUTES_PER_DAY);
            const uptime = Number((((MINUTES_PER_DAY - downMinutes) / MINUTES_PER_DAY) * 100).toFixed(2));
            days.push({ date: key, uptime, downtime_minutes: Math.round(downMinutes) });
        }

        return res.status(200).json({ success: true, days });
    } catch (err) {
        log.error({ err, domainId: req.params.id }, 'Uptime history error');
        return res.status(500).json({
            error: 'UptimeFetchFailed',
            message: t('errors.domains.uptimeFailed', req.locale)
        });
    }
});

module.exports = router;
