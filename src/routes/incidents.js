'use strict';

const express = require('express');
const { requireAuth } = require('../middleware/auth');
const { rateLimiter } = require('../middleware/rateLimiter');
const { logger } = require('../config/logger');
const { t } = require('../i18n');
const { BUCKETS, signPaths } = require('../storage/screenshots');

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

module.exports = router;
