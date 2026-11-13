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
const { computeUptimeDays } = require('../lib/uptime');
const { latencyByDay, uptimeFromChecks } = require('../lib/checkStats');
const { scoreForDomain } = require('../lib/integrityScore');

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

/**
 * A group named by a create/update must belong to the same workspace as the
 * domain — the FK and RLS only validate the domain row, so without this a
 * domain could be linked to another workspace's group. Read through the
 * caller's RLS-scoped client: a group outside the caller's memberships can
 * never satisfy this.
 */
async function groupInWorkspace(client, groupId, workspaceId) {
    if (!groupId) return true;
    const { data } = await client
        .from('groups')
        .select('id')
        .eq('id', groupId)
        .eq('workspace_id', workspaceId)
        .maybeSingle();
    return !!data;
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
                dns_baseline,
                whois_baseline,
                baseline_hash,
                baseline_set_at,
                consecutive_failures,
                created_at,
                group:groups ( id, name )
            `, { count: 'exact' })
            .order('created_at', { ascending: false })
            .range(offset, offset + limit - 1);

        if (error) throw error;

        // Per-domain Integrity Score. One query for the workspace's open
        // incidents (bounded by open count, small), grouped per domain, then
        // pure math per row.
        const domainIds = (data || []).map(d => d.id);
        const { data: openIncidents } = domainIds.length > 0
            ? await req.userClient
                .from('incident_logs')
                .select('domain_id, type, severity, status')
                .in('domain_id', domainIds)
                .neq('status', 'resolved')
            : { data: [] };

        const incidentsByDomain = {};
        for (const inc of openIncidents || []) {
            (incidentsByDomain[inc.domain_id] = incidentsByDomain[inc.domain_id] || []).push(inc);
        }

        const withIntegrity = (data || []).map(({ dns_baseline, whois_baseline, ...rest }) => ({
            ...rest,
            integrity: {
                score: scoreForDomain(
                    { ...rest, dns_baseline, whois_baseline },
                    incidentsByDomain[rest.id] || []
                ).score,
                version: 1,
            },
        }));

        return res.status(200).json({
            success: true,
            domains: withIntegrity,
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
                dns_baseline,
                whois_baseline,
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
        const { baseline_screenshot_path, dns_baseline, whois_baseline, incidents, ...rest } = domain;
        const [baselineUrl, signedIncidents] = await Promise.all([
            signPath(BUCKETS.BASELINES, baseline_screenshot_path),
            signIncidentScreenshots(incidents)
        ]);

        const integrity = scoreForDomain(
            { ...domain, dns_baseline, whois_baseline },
            incidents
        );

        return res.status(200).json({
            success: true,
            domain: {
                ...rest,
                dns_baseline,
                whois_baseline: whois_baseline ? { registrar: whois_baseline.registrar, expiry: whois_baseline.expiry } : null,
                baseline_screenshot_url: baselineUrl,
                incidents: signedIncidents,
                integrity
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

        // Bound before parsing or DNS work: a 100KB "URL" is abuse input, and
        // validateTargetUrl would otherwise resolve it in earnest.
        if (typeof url !== 'string' || url.length > 2048) {
            return res.status(400).json({
                error: 'InvalidUrl',
                message: t('errors.domains.invalidUrl', req.locale)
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

        if (!(await groupInWorkspace(req.userClient, group_id, workspace.id))) {
            return res.status(400).json({
                error: 'GroupNotFound',
                message: t('errors.groups.notFound', req.locale)
            });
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
            if (typeof updates.url !== 'string' || updates.url.length > 2048) {
                return res.status(400).json({
                    error: 'InvalidUrl',
                    message: t('errors.domains.invalidUrl', req.locale)
                });
            }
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

            // A different URL is a different site: every detector reference —
            // screenshot hash, content fingerprint, DNS, WHOIS — describes the
            // old one. Keeping them would open a guaranteed critical
            // defacement on the next check for a change the operator just made.
            const { data: currentDomain } = await req.userClient
                .from('domains')
                .select('url')
                .eq('id', id)
                .maybeSingle();
            if (currentDomain && currentDomain.url !== updates.url) {
                updates.baseline_hash = null;
                updates.baseline_content = null;
                updates.baseline_screenshot_path = null;
                updates.dns_baseline = null;
                updates.whois_baseline = null;
                updates.stack_baseline = null;
                updates.last_status = 'pending';
                updates.consecutive_failures = 0;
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
            // The plan that governs a domain is the plan of the workspace that
            // owns the domain — not whichever of the caller's memberships this
            // query happens to return first.
            const { data: domainRow } = await req.userClient
                .from('domains')
                .select('workspace_id, workspace:workspaces(plan_tier)')
                .eq('id', id)
                .maybeSingle();

            if (domainRow?.workspace) {
                const plan = getPlan(domainRow.workspace.plan_tier);
                if (plan && updates.check_interval < plan.min_check_interval) {
                    return res.status(400).json({
                        error: `Minimum check interval for your plan is ${plan.min_check_interval}s.`
                    });
                }
            }
        }

        // A cross-workspace group_id would write cleanly (the FK never checks
        // the group's workspace) and corrupt the grouping model. Ungrouping
        // (null) needs no validation and no extra query.
        if (updates.group_id !== undefined && updates.group_id !== null) {
            const { data: domainRow } = await req.userClient
                .from('domains')
                .select('workspace_id')
                .eq('id', id)
                .maybeSingle();
            if (!domainRow) {
                return res.status(404).json({
                    error: 'DomainNotFound',
                    message: t('errors.domains.notFound', req.locale)
                });
            }
            if (!(await groupInWorkspace(req.userClient, updates.group_id, domainRow.workspace_id))) {
                return res.status(400).json({
                    error: 'GroupNotFound',
                    message: t('errors.groups.notFound', req.locale)
                });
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

        // A malformed id makes PostgREST 500 — say bad request instead.
        const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
        if (!uuidRegex.test(id)) {
            return res.status(404).json({
                error: 'DomainNotFound',
                message: t('errors.domains.notFound', req.locale)
            });
        }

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

router.post('/:id/check', rateLimiter('strict', 'manual-check'), async (req, res) => {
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

        // ── SSRF validation before anything stateful ────────────────────
        // Runs before the cooldown and throttle: a request that is going to be
        // rejected must not consume the caller's one check.
        try {
            await validateTargetUrl(domain.url);
        } catch (ssrfErr) {
            return res.status(400).json({ error: `URL blocked by security policy: ${ssrfErr.message}` });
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

        // ── Per-domain cooldown — fail closed when Redis is down ────────
        const cooldownKey = `manual-check:${domain.id}`;
        try {
            const exists = await redis.set(cooldownKey, '1', 'EX', MANUAL_CHECK_COOLDOWN_S, 'NX');
            if (!exists) {
                const ttl = await redis.ttl(cooldownKey);
                return res.status(429).json({
                    error: 'CheckCooldown',
                    message: t('errors.domains.cooldown', req.locale, { seconds: ttl }),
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

        // ── SSRF validation before enqueuing ────────────────────────────
        // (Already validated above, before the cooldown/throttle gates.)

        // Push high-priority job to BullMQ
        const now = Date.now();
        const job = await domainCheckQueue.add(
            'check',
            {
                domainId: domain.id,
                url: domain.url,
                workspaceId: domain.workspace_id,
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

        // Check-outcome series first (honest: missing coverage = null), the
        // incident-derived series as fallback for domains older than their
        // data. The status page answers from the same math.
        const { data: checks, error: checkErr } = await req.userClient
            .from('check_results')
            .select('status, response_ms, checked_at')
            .eq('domain_id', id)
            .gte('checked_at', since.toISOString())
            .order('checked_at', { ascending: true });
        if (checkErr) throw checkErr;

        const checkDays = uptimeFromChecks(checks || [], 30);
        const covered = checkDays.some(x => x.uptime != null);
        const days = covered
            ? checkDays.map(x => ({ date: x.date, uptime: x.uptime }))
            : computeUptimeDays(incidents);

        // 24h phase medians — the profiling answer ("which phase eats the
        // check budget") comes from the series, not a language hunch.
        const phaseMedian = (key) => {
            const vals = (checks || [])
                .filter(c => new Date(c.checked_at) >= new Date(Date.now() - 24 * 60 * 60 * 1000) && c[key] != null)
                .map(c => c[key]).sort((a, b) => a - b);
            return vals.length === 0 ? null : vals[Math.floor(vals.length / 2)];
        };

        return res.status(200).json({
            success: true,
            days,
            source: covered ? 'checks' : 'incidents',
            latencyByDay: latencyByDay(checks || [], 30).map(({ date, median }) => ({ date, median })),
            phases: {
                httpMs: phaseMedian('http_ms'),
                sslMs: phaseMedian('ssl_ms'),
                pageMs: phaseMedian('page_ms'),
                hashMs: phaseMedian('hash_ms'),
            },
        });
    } catch (err) {
        log.error({ err, domainId: req.params.id }, 'Uptime history error');
        return res.status(500).json({
            error: 'UptimeFetchFailed',
            message: t('errors.domains.uptimeFailed', req.locale)
        });
    }
});

module.exports = router;
