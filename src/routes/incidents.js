'use strict';

const express = require('express');
const { supabaseAdmin } = require('../config/supabase');
const { requireAuth, requireWorkspace, requireRole } = require('../middleware/auth');
const { rateLimiter } = require('../middleware/rateLimiter');
const { logger } = require('../config/logger');
const { t } = require('../i18n');
const { BUCKETS, signPaths } = require('../storage/screenshots');
const { resolveOpenIncident } = require('../worker/incidents');
const { approveCurrentState } = require('../worker/baseline');
const { observeNameservers } = require('../worker/dns');
const { observeWhois } = require('../worker/whois');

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
        const VALID_TYPES = ['downtime', 'defacement', 'ssl_expiry', 'ssl_warning', 'dns_change', 'domain_expiry', 'whois_change', 'vulnerable_stack'];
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
                notified_at,
                suppressed_reason,
                acknowledged_at,
                created_at,
                domain:domains ( id, url )
            `, { count: 'exact' });

        // Apply filters (only whitelisted values)
        if (type && VALID_TYPES.includes(type)) query = query.eq('type', type);
        if (severity && VALID_SEVERITIES.includes(severity)) query = query.eq('severity', severity);
        if (status && VALID_STATUSES.includes(status)) query = query.eq('status', status);
        if (domain_id && UUID_RE.test(domain_id)) query = query.eq('domain_id', domain_id);

        // Scope to the caller's active workspace when the header is present.
        // RLS already guarantees membership; this keeps a multi-workspace user's
        // list from silently mixing workspaces like every other collection does.
        const workspaceId = req.headers['x-workspace-id'];
        if (workspaceId && UUID_RE.test(workspaceId)) {
            query = query.eq('workspace_id', workspaceId);
        }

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
        const oneDayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
        const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
        const fourteenDaysAgo = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000).toISOString();

        const domainCount = (filter) => {
            let q = req.userClient.from('domains').select('id', { count: 'exact', head: true });
            return filter ? q.eq(filter.field, filter.value) : q;
        };
        const incidentCount = (filter) => {
            let q = req.userClient.from('incident_logs').select('id', { count: 'exact', head: true });
            return filter ? q.gte('created_at', filter) : q;
        };

        // The independent figures run concurrently. Status counts are head-counts
        // over the known enum instead of pulling every domain row to count in JS;
        // the two breakdowns stay single range queries (30/14 days, workspace-
        // scoped) and are only touched client-side for their known keys.
        const [
            totalDomains, activeDomains, recentIncidents, totalIncidents,
            healthy, down, defaced, sslWarnings, pending,
            incidentsByType, incidentsForChart
        ] = await Promise.all([
            domainCount(null),
            domainCount({ field: 'is_active', value: true }),
            incidentCount(oneDayAgo),
            incidentCount(null),
            domainCount({ field: 'last_status', value: 'healthy' }),
            domainCount({ field: 'last_status', value: 'down' }),
            domainCount({ field: 'last_status', value: 'defaced' }),
            domainCount({ field: 'last_status', value: 'ssl_warning' }),
            domainCount({ field: 'last_status', value: 'pending' }),
            req.userClient.from('incident_logs').select('type').gte('created_at', thirtyDaysAgo),
            req.userClient.from('incident_logs').select('created_at').gte('created_at', fourteenDaysAgo)
        ]).then(results => results.map(r => {
            if (r.error) throw r.error;
            return r.count !== undefined ? r.count : r.data;
        }));

        const statusCounts = {
            healthy: healthy || 0,
            down: down || 0,
            defaced: defaced || 0,
            ssl_warning: sslWarnings || 0,
            pending: pending || 0
        };

        // Calculate uptime percentage
        const monitoredDomains = activeDomains || 0;
        const healthyCount = statusCounts.healthy;
        const uptimePercent = monitoredDomains > 0
            ? Math.round((healthyCount / monitoredDomains) * 10000) / 100
            : 100;

        const incidentBreakdown = {
            downtime: 0,
            defacement: 0,
            ssl_expiry: 0,
            ssl_warning: 0,
            dns_change: 0,
            domain_expiry: 0,
            whois_change: 0
        };
        (incidentsByType || []).forEach(i => {
            if (incidentBreakdown[i.type] !== undefined) {
                incidentBreakdown[i.type]++;
            }
        });

        // Activity by day (last 14 days) for dashboard chart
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
// GET /api/incidents/export — CSV download of the workspace's incidents
// ----------------------------------------------------------------------------
// Machine-readable export: headers, timestamps (ISO 8601) and values stay
// English/ASCII by the same decision as the weekly PDF and the webhook replies
// — spreadsheets and importers consume this, not people reading prose. A BOM is
// prepended so Excel opens the UTF-8 Arabic domain URLs correctly.
// Bounded: an unbounded export is a memory problem waiting for a big workspace.
// ============================================================================
const CSV_MAX_ROWS = parseInt(process.env.INCIDENT_EXPORT_MAX_ROWS, 10) || 10000;
const CSV_COLUMNS = [
    'id', 'created_at', 'type', 'severity', 'status', 'resolution',
    'domain_url', 'occurrence_count', 'last_seen_at', 'resolved_at',
    'variance', 'status_code', 'final_url'
];

function csvEscape(value) {
    if (value === null || value === undefined) return '';
    const str = String(value);
    // Quote anything a spreadsheet could misread; double embedded quotes.
    if (/[",\n\r]/.test(str)) return `"${str.replace(/"/g, '""')}"`;
    return str;
}

router.get('/export', async (req, res) => {
    try {
        const VALID_TYPES = ['downtime', 'defacement', 'ssl_expiry', 'ssl_warning', 'dns_change', 'domain_expiry', 'whois_change'];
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
                resolved_at,
                created_at,
                details,
                domain:domains ( url )
            `)
            .order('created_at', { ascending: true })
            .limit(CSV_MAX_ROWS);

        if (VALID_TYPES.includes(req.query.type)) query = query.eq('type', req.query.type);
        if (VALID_SEVERITIES.includes(req.query.severity)) query = query.eq('severity', req.query.severity);
        if (VALID_STATUSES.includes(req.query.status)) query = query.eq('status', req.query.status);

        const workspaceId = req.headers['x-workspace-id'];
        if (workspaceId && UUID_RE.test(workspaceId)) {
            query = query.eq('workspace_id', workspaceId);
        }

        const { data, error } = await query;
        if (error) throw error;

        const lines = [CSV_COLUMNS.join(',')];
        for (const inc of data || []) {
            lines.push([
                inc.id,
                inc.created_at,
                inc.type,
                inc.severity,
                inc.status,
                inc.resolution,
                inc.domain?.url,
                inc.occurrence_count,
                inc.last_seen_at,
                inc.resolved_at,
                inc.details?.variance,
                inc.details?.status_code,
                inc.details?.final_url
            ].map(csvEscape).join(','));
        }

        // Truncation is reported inside the file — a silently short export is
        // indistinguishable from a complete one.
        if ((data || []).length === CSV_MAX_ROWS) {
            lines.push(`# truncated at ${CSV_MAX_ROWS} rows; narrow the filters and export again`);
        }

        const filename = `incidents-${new Date().toISOString().slice(0, 10)}.csv`;
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
        return res.status(200).send('\uFEFF' + lines.join('\r\n'));
    } catch (err) {
        log.error({ err }, 'CSV export error');
        return res.status(500).json({
            error: 'IncidentExportFailed',
            message: t('errors.incidents.exportFailed', req.locale)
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

// Re-baselineable incident types: the record verifiably changed, so accepting
// means "observe the current truth and make it the reference" — no
// false_positive exists for either. Shape of the observation must match the
// column the monitor compares against.
const MANUAL_BASELINES = {
    dns_change: {
        column: 'dns_baseline',
        async observe(url) {
            return { nameservers: await observeNameservers(new URL(url).hostname), observedAt: new Date().toISOString() };
        },
    },
    whois_change: {
        column: 'whois_baseline',
        async observe(url) {
            const observed = await observeWhois(new URL(url).hostname);
            if (!observed) throw new Error('WHOIS record unavailable');
            return {
                registrar: observed.registrar,
                statuses: observed.statuses,
                expiry: observed.expiresAt,
                observedAt: new Date().toISOString(),
            };
        },
    },
};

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

        if (!['defacement', ...Object.keys(MANUAL_BASELINES)].includes(incident.type)) {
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

        // Re-baselineable incidents accept only: the record verifiably
        // changed, so "false positive" is not a thing to record. Accepting
        // means the change is legitimate — re-observe and re-baseline.
        const baselineKind = MANUAL_BASELINES[incident.type];
        if (baselineKind) {
            if (resolution !== 'accepted') {
                return res.status(400).json({
                    error: 'InvalidResolution',
                    message: t('errors.incidents.invalidResolution', req.locale)
                });
            }

            const { data: domain } = await supabaseAdmin
                .from('domains')
                .select('id, url, workspace_id')
                .eq('id', incident.domain_id)
                .eq('workspace_id', req.workspace.id)
                .maybeSingle();

            if (!domain) {
                return res.status(404).json({
                    error: 'DomainNotFound',
                    message: t('errors.domains.notFound', req.locale)
                });
            }

            const observation = await baselineKind.observe(domain.url);
            const { error: baselineErr } = await supabaseAdmin
                .from('domains')
                .update({ [baselineKind.column]: observation })
                .eq('id', domain.id);
            if (baselineErr) throw baselineErr;

            const closed = await resolveOpenIncident({
                domainId: incident.domain_id,
                type: incident.type,
                resolution: 'accepted',
                force: true
            });

            if (!closed.resolved) {
                return res.status(409).json({
                    error: 'IncidentAlreadyResolved',
                    message: t('errors.incidents.alreadyResolved', req.locale)
                });
            }

            log.info({ incidentId: id, domainId: domain.id, type: incident.type, userId: req.user.id },
                'Change accepted — baseline renewed');

            return res.status(200).json({
                success: true,
                resolution,
                baseline_reset: true,
                incident: { id, status: 'resolved' }
            });
        }

        let baselineReset = false;

        if (resolution === 'accepted') {
            // Capture once and move BOTH baselines — the screenshot hash and the
            // content fingerprint — from that single capture. Promoting only the
            // hash recorded on the incident would leave the content baseline
            // describing the pre-change page, and the very next check would
            // re-flag what was just accepted.
            const { data: domain } = await supabaseAdmin
                .from('domains')
                .select('id, url, workspace_id')
                .eq('id', incident.domain_id)
                .eq('workspace_id', req.workspace.id)
                .maybeSingle();

            if (!domain) {
                return res.status(404).json({
                    error: 'DomainNotFound',
                    message: t('errors.domains.notFound', req.locale)
                });
            }

            await approveCurrentState({
                domainId: domain.id,
                workspaceId: domain.workspace_id,
                url: domain.url
            });

            baselineReset = true;
            log.info({ incidentId: id, domainId: domain.id, userId: req.user.id },
                'Both baselines approved from accepted defacement');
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

