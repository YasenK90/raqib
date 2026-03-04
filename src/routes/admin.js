'use strict';

const express = require('express');
const { supabaseAdmin } = require('../config/supabase');
const { requireAuth } = require('../middleware/auth');
const { requireAdmin } = require('../middleware/adminAuth');
const { rateLimiter } = require('../middleware/rateLimiter');

const router = express.Router();

// All admin routes require auth + admin check
router.use(rateLimiter('standard'));
router.use(requireAuth);
router.use(requireAdmin);

// ============================================================================
// GET /api/admin/stats — Platform-wide statistics
// ============================================================================
router.get('/stats', async (req, res) => {
    try {
        // Total agencies
        const { count: totalAgencies } = await supabaseAdmin
            .from('agencies')
            .select('*', { count: 'exact', head: true });

        // Active subscriptions
        const { count: activeSubscriptions } = await supabaseAdmin
            .from('agencies')
            .select('*', { count: 'exact', head: true })
            .eq('subscription_status', 'active');

        // Trialing agencies
        const { count: trialingAgencies } = await supabaseAdmin
            .from('agencies')
            .select('*', { count: 'exact', head: true })
            .eq('subscription_status', 'trialing');

        // Total domains
        const { count: totalDomains } = await supabaseAdmin
            .from('domains')
            .select('*', { count: 'exact', head: true });

        // Active domains
        const { count: activeDomains } = await supabaseAdmin
            .from('domains')
            .select('*', { count: 'exact', head: true })
            .eq('is_active', true);

        // Total incidents
        const { count: totalIncidents } = await supabaseAdmin
            .from('incident_logs')
            .select('*', { count: 'exact', head: true });

        // Incidents in the last 24 hours
        const oneDayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
        const { count: recentIncidents } = await supabaseAdmin
            .from('incident_logs')
            .select('*', { count: 'exact', head: true })
            .gte('created_at', oneDayAgo);

        // Domains by status
        const { data: statusData } = await supabaseAdmin
            .from('domains')
            .select('last_status');

        const statusCounts = {};
        (statusData || []).forEach(d => {
            statusCounts[d.last_status] = (statusCounts[d.last_status] || 0) + 1;
        });

        // Plan tier breakdown
        const { data: tierData } = await supabaseAdmin
            .from('agencies')
            .select('plan_tier');

        const planBreakdown = {};
        (tierData || []).forEach(a => {
            planBreakdown[a.plan_tier] = (planBreakdown[a.plan_tier] || 0) + 1;
        });

        return res.json({
            success: true,
            stats: {
                totalAgencies: totalAgencies || 0,
                activeSubscriptions: activeSubscriptions || 0,
                trialingAgencies: trialingAgencies || 0,
                totalDomains: totalDomains || 0,
                activeDomains: activeDomains || 0,
                totalIncidents: totalIncidents || 0,
                recentIncidents: recentIncidents || 0,
                statusCounts,
                planBreakdown
            }
        });
    } catch (err) {
        console.error('[Admin] Stats error:', err.message);
        return res.status(500).json({ error: 'Failed to fetch admin stats.' });
    }
});

// ============================================================================
// GET /api/admin/agencies — List all agencies
// ============================================================================
router.get('/agencies', async (req, res) => {
    try {
        const { data: agencies, error } = await supabaseAdmin
            .from('agencies')
            .select('id, name, email, subscription_status, plan_tier, max_domains, created_at, updated_at')
            .order('created_at', { ascending: false });

        if (error) throw error;

        // Get domain counts per agency
        const { data: domainCounts } = await supabaseAdmin
            .from('domains')
            .select('agency_id');

        const countMap = {};
        (domainCounts || []).forEach(d => {
            countMap[d.agency_id] = (countMap[d.agency_id] || 0) + 1;
        });

        const enriched = (agencies || []).map(a => ({
            ...a,
            domain_count: countMap[a.id] || 0
        }));

        return res.json({ success: true, agencies: enriched });
    } catch (err) {
        console.error('[Admin] List agencies error:', err.message);
        return res.status(500).json({ error: 'Failed to list agencies.' });
    }
});

// ============================================================================
// GET /api/admin/agencies/:id — Get single agency detail
// ============================================================================
router.get('/agencies/:id', async (req, res) => {
    try {
        const { data: agency, error } = await supabaseAdmin
            .from('agencies')
            .select('*')
            .eq('id', req.params.id)
            .single();

        if (error || !agency) {
            return res.status(404).json({ error: 'Agency not found.' });
        }

        // Get domains for this agency
        const { data: domains } = await supabaseAdmin
            .from('domains')
            .select('id, url, is_active, last_status, last_checked_at')
            .eq('agency_id', agency.id)
            .order('created_at', { ascending: false });

        // Get recent incidents
        const { data: incidents } = await supabaseAdmin
            .from('incident_logs')
            .select('id, type, severity, created_at, domain_id')
            .eq('agency_id', agency.id)
            .order('created_at', { ascending: false })
            .limit(20);

        return res.json({
            success: true,
            agency,
            domains: domains || [],
            incidents: incidents || []
        });
    } catch (err) {
        console.error('[Admin] Get agency error:', err.message);
        return res.status(500).json({ error: 'Failed to get agency.' });
    }
});

// ============================================================================
// PATCH /api/admin/agencies/:id — Update agency (plan, limits, status)
// ============================================================================
router.patch('/agencies/:id', async (req, res) => {
    try {
        const allowedFields = ['plan_tier', 'max_domains', 'subscription_status', 'name'];
        const updates = {};

        for (const field of allowedFields) {
            if (req.body[field] !== undefined) {
                updates[field] = req.body[field];
            }
        }

        if (Object.keys(updates).length === 0) {
            return res.status(400).json({ error: 'No valid fields to update.' });
        }

        const { data: agency, error } = await supabaseAdmin
            .from('agencies')
            .update(updates)
            .eq('id', req.params.id)
            .select()
            .single();

        if (error) throw error;

        return res.json({ success: true, agency });
    } catch (err) {
        console.error('[Admin] Update agency error:', err.message);
        return res.status(500).json({ error: 'Failed to update agency.' });
    }
});

// ============================================================================
// GET /api/admin/domains — List all domains (paginated)
// ============================================================================
router.get('/domains', async (req, res) => {
    try {
        const page = Math.max(1, parseInt(req.query.page) || 1);
        const limit = Math.min(100, Math.max(1, parseInt(req.query.limit) || 25));
        const offset = (page - 1) * limit;
        const status = req.query.status;

        let query = supabaseAdmin
            .from('domains')
            .select('id, url, is_active, last_status, last_checked_at, check_interval, consecutive_failures, agency_id, client_id, created_at', { count: 'exact' });

        if (status) {
            query = query.eq('last_status', status);
        }

        const { data: domains, count, error } = await query
            .order('created_at', { ascending: false })
            .range(offset, offset + limit - 1);

        if (error) throw error;

        // Get agency names
        const agencyIds = [...new Set((domains || []).map(d => d.agency_id))];
        const { data: agencies } = await supabaseAdmin
            .from('agencies')
            .select('id, name')
            .in('id', agencyIds);

        const agencyMap = {};
        (agencies || []).forEach(a => { agencyMap[a.id] = a.name; });

        const enriched = (domains || []).map(d => ({
            ...d,
            agency_name: agencyMap[d.agency_id] || 'Unknown'
        }));

        return res.json({
            success: true,
            domains: enriched,
            pagination: {
                page,
                limit,
                total: count || 0,
                totalPages: Math.ceil((count || 0) / limit)
            }
        });
    } catch (err) {
        console.error('[Admin] List domains error:', err.message);
        return res.status(500).json({ error: 'Failed to list domains.' });
    }
});

// ============================================================================
// GET /api/admin/incidents — List all incidents (paginated)
// ============================================================================
router.get('/incidents', async (req, res) => {
    try {
        const page = Math.max(1, parseInt(req.query.page) || 1);
        const limit = Math.min(100, Math.max(1, parseInt(req.query.limit) || 25));
        const offset = (page - 1) * limit;
        const type = req.query.type;
        const severity = req.query.severity;

        let query = supabaseAdmin
            .from('incident_logs')
            .select('id, domain_id, agency_id, type, severity, details, created_at', { count: 'exact' });

        if (type) query = query.eq('type', type);
        if (severity) query = query.eq('severity', severity);

        const { data: incidents, count, error } = await query
            .order('created_at', { ascending: false })
            .range(offset, offset + limit - 1);

        if (error) throw error;

        // Enrich with domain URLs and agency names
        const domainIds = [...new Set((incidents || []).map(i => i.domain_id))];
        const agencyIds = [...new Set((incidents || []).map(i => i.agency_id))];

        const [{ data: domains }, { data: agencies }] = await Promise.all([
            supabaseAdmin.from('domains').select('id, url').in('id', domainIds),
            supabaseAdmin.from('agencies').select('id, name').in('id', agencyIds)
        ]);

        const domainMap = {};
        (domains || []).forEach(d => { domainMap[d.id] = d.url; });
        const agencyMap = {};
        (agencies || []).forEach(a => { agencyMap[a.id] = a.name; });

        const enriched = (incidents || []).map(i => ({
            ...i,
            domain_url: domainMap[i.domain_id] || 'Unknown',
            agency_name: agencyMap[i.agency_id] || 'Unknown'
        }));

        return res.json({
            success: true,
            incidents: enriched,
            pagination: {
                page,
                limit,
                total: count || 0,
                totalPages: Math.ceil((count || 0) / limit)
            }
        });
    } catch (err) {
        console.error('[Admin] List incidents error:', err.message);
        return res.status(500).json({ error: 'Failed to list incidents.' });
    }
});

module.exports = router;
