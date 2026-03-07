'use strict';

const express = require('express');
const { requireAuth } = require('../middleware/auth');
const { rateLimiter } = require('../middleware/rateLimiter');
const { logger } = require('../config/logger');

const log = logger.child({ component: 'incidents' });
const router = express.Router();

router.use(requireAuth);
router.use(rateLimiter('standard'));

// ============================================================================
// GET /api/incidents — List incidents with pagination and filtering
// ============================================================================
router.get('/', async (req, res) => {
    try {
        const {
            page = 1,
            limit = 25,
            type,          // downtime, defacement, ssl_expiry, ssl_warning
            severity,      // low, medium, high, critical
            domain_id
        } = req.query;

        const offset = (parseInt(page, 10) - 1) * parseInt(limit, 10);

        let query = req.userClient
            .from('incident_logs')
            .select(`
                id,
                type,
                severity,
                details,
                screenshot_url,
                resolved_at,
                created_at,
                domain:domains ( id, url )
            `, { count: 'exact' });

        // Apply filters
        if (type) query = query.eq('type', type);
        if (severity) query = query.eq('severity', severity);
        if (domain_id) query = query.eq('domain_id', domain_id);

        query = query
            .order('created_at', { ascending: false })
            .range(offset, offset + parseInt(limit, 10) - 1);

        const { data, error, count } = await query;

        if (error) throw error;

        return res.status(200).json({
            success: true,
            incidents: data || [],
            pagination: {
                page: parseInt(page, 10),
                limit: parseInt(limit, 10),
                total: count || 0,
                totalPages: Math.ceil((count || 0) / parseInt(limit, 10))
            }
        });
    } catch (err) {
        log.error({ err }, 'List error');
        return res.status(500).json({ error: 'Failed to fetch incidents.' });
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
        return res.status(500).json({ error: 'Failed to fetch stats.' });
    }
});

module.exports = router;
