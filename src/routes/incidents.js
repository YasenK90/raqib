'use strict';

const express = require('express');
const { supabaseAdmin } = require('../config/supabase');
const { requireAuth, requireWorkspace, requireRole } = require('../middleware/auth');
const { rateLimiter } = require('../middleware/rateLimiter');
const { logger } = require('../config/logger');
const { t } = require('../i18n');
const { BUCKETS, signPaths } = require('../storage/screenshots');
const { resolveOpenIncident } = require('../worker/incidents');

const log = logger.child({ component: 'incidents' });
const router = express.Router();

// UUID v4 format validator
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Replace stored `screenshot_path` values with freshly signed URLs, in one
 * batched signing call for the whole page.
 *
 * The response field stays named `screenshot_url` and still carries a URL, so
 * existing consumers are unaffected — only what is stored changed. Signing
 * happens on read because signed URLs expire and therefore cannot be persisted,
 * and the buckets are private, so the old stored `getPublicUrl` result would have
 * 400'd on fetch.
 */
async function withSignedScreenshots(rows) {
    const incidents = rows || [];
    if (incidents.length === 0) return [];

    const signed = await signPaths(BUCKETS.INCIDENTS, incidents.map(i => i.screenshot_path));

    return incidents.map(({ screenshot_path, ...incident }) => ({
        ...incident,
        screenshot_url: screenshot_path ? (signed[screenshot_path] || null) : null
    }));
}

router.use(requireAuth);
router.use(rateLimiter('standard'));

// ============================================================================
// GET /api/incidents — List incidents with pagination and filtering
// ============================================================================
router.get('/', async (req, res) => {
    try {
        const {
            type,          // downtime, defacement, ssl_expiry, ssl_warning
            severity,      // low, medium, high, critical
            status,        // open, acknowledged, resolved
            domain_id
        } = req.query;

        const page = Math.max(1, Math.min(10000, parseInt(req.query.page, 10) || 1));
        const limit = Math.max(1, Math.min(100, parseInt(req.query.limit, 10) || 25));
        const offset = (page - 1) * limit;

        // Whitelist filter values to prevent injection via query params
        const VALID_TYPES = ['downtime', 'defacement', 'ssl_expiry', 'ssl_warning'];
        const VALID_SEVERITIES = ['low', 'medium', 'high', 'critical'];
        const VALID_STATUSES = ['open', 'acknowledged', 'resolved'];

        let query = req.userClient
            .from('incident_logs')
            .select(`
                id,
                type,
                severity,
                status,
                resolution,
                occurrence_count,
                last_seen_at,
                details,
                screenshot_path,
                resolved_at,
                acknowledged_at,
                created_at,
                domain:domains ( id, url )
            `, { count: 'exact' });

        // Apply filters (only whitelisted values)
        if (type && VALID_TYPES.includes(type)) query = query.eq('type', type);
        if (severity && VALID_SEVERITIES.includes(severity)) query = query.eq('severity', severity);
        if (status && VALID_STATUSES.includes(status)) query = query.eq('status', status);
        if (domain_id && UUID_RE.test(domain_id)) query = query.eq('domain_id', domain_id);

        query = query
            .order('created_at', { ascending: false })
            .range(offset, offset + limit - 1);

        const { data, error, count } = await query;

        if (error) throw error;

        return res.status(200).json({
            success: true,
            incidents: await withSignedScreenshots(data),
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
            error: 'IncidentsFetchFailed',
            message: t('errors.incidents.fetchFailed', req.locale)
        });
    }
});

// ============================================================================
// GET /api/incidents/stats — Dashboard statistics
// ============================================================================
router.get('/stats', async (req, res) => {
    try {
        // Total domains
        const { count: totalDomains } = await req.userClient
            .from('domains')
            .select('id', { count: 'exact', head: true });

        // Active domains
        const { count: activeDomains } = await req.userClient
            .from('domains')
            .select('id', { count: 'exact', head: true })
            .eq('is_active', true);

        // Domains by status
        const { data: domainStatuses } = await req.userClient
            .from('domains')
            .select('last_status');

        const statusCounts = {
            healthy: 0,
            down: 0,
            defaced: 0,
            ssl_warning: 0,
            pending: 0
        };

        (domainStatuses || []).forEach(d => {
            if (statusCounts[d.last_status] !== undefined) {
                statusCounts[d.last_status]++;
            }
        });

        // Calculate uptime percentage
        const monitoredDomains = activeDomains || 0;
        const healthyCount = statusCounts.healthy;
        const uptimePercent = monitoredDomains > 0
            ? Math.round((healthyCount / monitoredDomains) * 10000) / 100
            : 100;

        // Recent incidents (last 24h)
        const oneDayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
        const { count: recentIncidents } = await req.userClient
            .from('incident_logs')
            .select('id', { count: 'exact', head: true })
            .gte('created_at', oneDayAgo);

        // Incident breakdown by type (last 30 days)
        const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
        const { data: incidentsByType } = await req.userClient
            .from('incident_logs')
            .select('type')
            .gte('created_at', thirtyDaysAgo);

        const incidentBreakdown = {
            downtime: 0,
            defacement: 0,
            ssl_expiry: 0,
            ssl_warning: 0
        };

        (incidentsByType || []).forEach(i => {
            if (incidentBreakdown[i.type] !== undefined) {
                incidentBreakdown[i.type]++;
            }
        });

        // Total incidents all time
        const { count: totalIncidents } = await req.userClient
            .from('incident_logs')
            .select('id', { count: 'exact', head: true });

        // SSL warnings (domains with SSL expiring)
        const { count: sslWarnings } = await req.userClient
            .from('domains')
            .select('id', { count: 'exact', head: true })
            .eq('last_status', 'ssl_warning');

        // Activity by day (last 14 days) for dashboard chart
        const fourteenDaysAgo = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000).toISOString();
        const { data: incidentsForChart } = await req.userClient
            .from('incident_logs')
            .select('created_at')
            .gte('created_at', fourteenDaysAgo);
        const countByDay = {};
        for (let i = 0; i < 14; i++) {
            const d = new Date();
            d.setDate(d.getDate() - (13 - i));
            const key = d.toISOString().slice(0, 10);
            countByDay[key] = 0;
        }
        (incidentsForChart || []).forEach(inc => {
            const key = inc.created_at.slice(0, 10);
            if (countByDay[key] !== undefined) countByDay[key]++;
        });
        const activityByDay = Object.entries(countByDay)
            .sort((a, b) => a[0].localeCompare(b[0]))
            .map(([date, count]) => ({ date, count }));

        return res.status(200).json({
            success: true,
            stats: {
                totalDomains: totalDomains || 0,
                activeDomains: activeDomains || 0,
                statusCounts,
                uptimePercent,
                recentIncidents24h: recentIncidents || 0,
                totalIncidents: totalIncidents || 0,
                incidentBreakdown,
                sslWarnings: sslWarnings || 0,
                activityByDay
            }
        });
    } catch (err) {
        log.error({ err }, 'Stats error');
        return res.status(500).json({
            error: 'IncidentStatsFailed',
            message: t('errors.incidents.statsFailed', req.locale)
        });
    }
});

// ============================================================================
// LIFECYCLE TRANSITIONS
// ----------------------------------------------------------------------------
// Both routes take `requireWorkspace` individually rather than on the router, so
// the existing list and stats endpoints keep working exactly as before.
//
// They also scope through `supabaseAdmin` with an explicit workspace filter
// rather than `req.userClient`, matching how baselines.js already handles
// mutations: RLS on incident_logs grants SELECT only, and the role gate lives in
// middleware where it is legible.
// ============================================================================

const MANUAL_RESOLUTIONS = ['accepted', 'false_positive'];

/** Fetch an incident, scoped to the caller's workspace. */
async function findIncident(id, workspaceId) {
    const { data } = await supabaseAdmin
        .from('incident_logs')
        .select('id, type, status, domain_id, details, screenshot_path')
        .eq('id', id)
        .eq('workspace_id', workspaceId)
        .maybeSingle();

    return data || null;
}

// ============================================================================
// POST /api/incidents/:id/acknowledge — "seen, being worked"
// ============================================================================
// Any member: seeing an incident is not a privileged act. Acknowledging holds an
// incident open while suppressing re-notification, which is the state
// sub-project 2's escalation ladder will read.
router.post('/:id/acknowledge', requireWorkspace, async (req, res) => {
    const { id } = req.params;

    if (!UUID_RE.test(id)) {
        return res.status(400).json({
            error: 'InvalidIncidentId',
            message: t('errors.incidents.invalidId', req.locale)
        });
    }

    try {
        const incident = await findIncident(id, req.workspace.id);

        if (!incident) {
            return res.status(404).json({
                error: 'IncidentNotFound',
                message: t('errors.incidents.notFound', req.locale)
            });
        }

        if (incident.status === 'resolved') {
            return res.status(409).json({
                error: 'IncidentAlreadyResolved',
                message: t('errors.incidents.alreadyResolved', req.locale)
            });
        }

        const acknowledgedAt = new Date().toISOString();
        const { error } = await supabaseAdmin
            .from('incident_logs')
            .update({
                status: 'acknowledged',
                acknowledged_at: acknowledgedAt,
                acknowledged_by: req.user.id
            })
            .eq('id', id)
            .eq('workspace_id', req.workspace.id);

        if (error) throw error;

        log.info({ incidentId: id, userId: req.user.id }, 'Incident acknowledged');

        return res.status(200).json({
            success: true,
            incident: { id, status: 'acknowledged', acknowledged_at: acknowledgedAt }
        });
    } catch (err) {
        log.error({ err, incidentId: id }, 'Acknowledge error');
        return res.status(500).json({
            error: 'IncidentAcknowledgeFailed',
            message: t('errors.incidents.acknowledgeFailed', req.locale)
        });
    }
});

// ============================================================================
// POST /api/incidents/:id/resolve — settle a defacement
// ============================================================================
// Owner/admin only, and defacement only.
//
// Everything else auto-resolves when its condition clears. A defacement cannot:
// the current hash keeps differing from the stored baseline, so only a person can
// say which of two things happened — the page legitimately changed (`accepted`,
// which promotes the flagged state to the new baseline) or the detector was wrong
// (`false_positive`, which leaves the baseline alone).
//
// `accepted` rewrites the reference the whole detector compares against, which is
// why this shares the owner/admin gate on POST /api/baselines/:id/reset.
router.post('/:id/resolve', requireWorkspace, requireRole('owner', 'admin'), async (req, res) => {
    const { id } = req.params;
    const { resolution } = req.body || {};

    if (!UUID_RE.test(id)) {
        return res.status(400).json({
            error: 'InvalidIncidentId',
            message: t('errors.incidents.invalidId', req.locale)
        });
    }

    // `recovered` is excluded deliberately: it means "the condition cleared on its
    // own", which only the worker is in a position to observe.
    if (!MANUAL_RESOLUTIONS.includes(resolution)) {
        return res.status(400).json({
            error: 'InvalidResolution',
            message: t('errors.incidents.invalidResolution', req.locale)
        });
    }

    try {
        const incident = await findIncident(id, req.workspace.id);

        if (!incident) {
            return res.status(404).json({
                error: 'IncidentNotFound',
                message: t('errors.incidents.notFound', req.locale)
            });
        }

        if (incident.type !== 'defacement') {
            return res.status(409).json({
                error: 'IncidentNotManuallyResolvable',
                message: t('errors.incidents.notManuallyResolvable', req.locale)
            });
        }

        if (incident.status === 'resolved') {
            return res.status(409).json({
                error: 'IncidentAlreadyResolved',
                message: t('errors.incidents.alreadyResolved', req.locale)
            });
        }

        let baselineReset = false;

        if (resolution === 'accepted') {
            // Promote the flagged state to the new baseline using the hash and
            // screenshot captured at detection time, rather than re-capturing:
            // the operator is accepting the page they were shown, and the live
            // page may have changed again since.
            const newHash = incident.details?.current_hash;

            if (newHash) {
                const { error } = await supabaseAdmin
                    .from('domains')
                    .update({
                        baseline_hash: newHash,
                        baseline_screenshot_path: incident.screenshot_path,
                        baseline_set_at: new Date().toISOString()
                    })
                    .eq('id', incident.domain_id)
                    .eq('workspace_id', req.workspace.id);

                if (error) throw error;
                baselineReset = true;
                log.info({ incidentId: id, domainId: incident.domain_id, userId: req.user.id },
                    'Baseline promoted from accepted defacement');
            } else {
                // No hash recorded (an older incident, or a failed capture). Say so
                // rather than silently resolving as though the baseline moved —
                // otherwise the next check re-flags the same page and the operator
                // has no idea why.
                log.warn({ incidentId: id }, 'Accepted defacement has no current_hash; baseline unchanged');
            }
        }

        const closed = await resolveOpenIncident({
            domainId: incident.domain_id,
            type: 'defacement',
            resolution,
            force: true
        });

        if (!closed.resolved) {
            return res.status(409).json({
                error: 'IncidentAlreadyResolved',
                message: t('errors.incidents.alreadyResolved', req.locale)
            });
        }

        log.info({ incidentId: id, resolution, userId: req.user.id }, 'Incident resolved');

        return res.status(200).json({
            success: true,
            resolution,
            baseline_reset: baselineReset,
            incident: { id, status: 'resolved' }
        });
    } catch (err) {
        log.error({ err, incidentId: id }, 'Resolve error');
        return res.status(500).json({
            error: 'IncidentResolveFailed',
            message: t('errors.incidents.resolveFailed', req.locale)
        });
    }
});

module.exports = router;

