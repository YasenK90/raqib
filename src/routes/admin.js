'use strict';

const express = require('express');
const { supabaseAdmin } = require('../config/supabase');
const { requireAuth } = require('../middleware/auth');
const { requireAdmin } = require('../middleware/adminAuth');
const { rateLimiter } = require('../middleware/rateLimiter');
const { logger } = require('../config/logger');
const { t } = require('../i18n');

const log = logger.child({ component: 'admin' });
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
        // Total workspaces
        const { count: totalWorkspaces } = await supabaseAdmin
            .from('workspaces')
            .select('*', { count: 'exact', head: true });

        // Active subscriptions
        const { count: activeSubscriptions } = await supabaseAdmin
            .from('workspaces')
            .select('*', { count: 'exact', head: true })
            .eq('subscription_status', 'active');

        // Trialing workspaces
        const { count: trialingWorkspaces } = await supabaseAdmin
            .from('workspaces')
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
            .from('workspaces')
            .select('plan_tier');

        const planBreakdown = {};
        (tierData || []).forEach(a => {
            planBreakdown[a.plan_tier] = (planBreakdown[a.plan_tier] || 0) + 1;
        });

        return res.json({
            success: true,
            stats: {
                totalWorkspaces: totalWorkspaces || 0,
                activeSubscriptions: activeSubscriptions || 0,
                trialingWorkspaces: trialingWorkspaces || 0,
                totalDomains: totalDomains || 0,
                activeDomains: activeDomains || 0,
                totalIncidents: totalIncidents || 0,
                recentIncidents: recentIncidents || 0,
                statusCounts,
                planBreakdown
            }
        });
    } catch (err) {
        log.error({ err }, 'Stats error');
        return res.status(500).json({
            error: 'AdminStatsFailed',
            message: t('errors.admin.statsFailed', req.locale)
        });
    }
});

// ============================================================================
// GET /api/admin/workspaces — List all workspaces
// ============================================================================
router.get('/workspaces', async (req, res) => {
    try {
        const { data: workspaces, error } = await supabaseAdmin
            .from('workspaces')
            .select('id, name, email, subscription_status, plan_tier, max_domains, created_at, updated_at')
            .order('created_at', { ascending: false });

        if (error) throw error;

        // Get domain counts per workspace
        const { data: domainCounts } = await supabaseAdmin
            .from('domains')
            .select('workspace_id');

        const countMap = {};
        (domainCounts || []).forEach(d => {
            countMap[d.workspace_id] = (countMap[d.workspace_id] || 0) + 1;
        });

        const enriched = (workspaces || []).map(w => ({
            ...w,
            domain_count: countMap[w.id] || 0
        }));

        return res.json({ success: true, workspaces: enriched });
    } catch (err) {
        log.error({ err }, 'List workspaces error');
        return res.status(500).json({
            error: 'AdminWorkspacesFailed',
            message: t('errors.admin.workspacesFailed', req.locale)
        });
    }
});

// ============================================================================
// GET /api/admin/workspaces/:id — Get single workspace detail
// ============================================================================
router.get('/workspaces/:id', async (req, res) => {
    try {
        const { data: workspace, error } = await supabaseAdmin
            .from('workspaces')
            .select('*')
            .eq('id', req.params.id)
            .single();

        if (error || !workspace) {
            return res.status(404).json({
                error: 'WorkspaceNotFound',
                message: t('errors.admin.workspaceNotFound', req.locale)
            });
        }

        // Get domains for this workspace
        const { data: domains } = await supabaseAdmin
            .from('domains')
            .select('id, url, is_active, last_status, last_checked_at')
            .eq('workspace_id', workspace.id)
            .order('created_at', { ascending: false });

        // Get recent incidents
        const { data: incidents } = await supabaseAdmin
            .from('incident_logs')
            .select('id, type, severity, created_at, domain_id')
            .eq('workspace_id', workspace.id)
            .order('created_at', { ascending: false })
            .limit(20);

        // Get members
        const { data: members } = await supabaseAdmin
            .from('memberships')
            .select('id, user_id, role, created_at')
            .eq('workspace_id', workspace.id);

        return res.json({
            success: true,
            workspace,
            domains: domains || [],
            incidents: incidents || [],
            members: members || []
        });
    } catch (err) {
        log.error({ err }, 'Get workspace error');
        return res.status(500).json({
            error: 'AdminWorkspaceFetchFailed',
            message: t('errors.admin.workspaceFetchFailed', req.locale)
        });
    }
});

// ============================================================================
// PATCH /api/admin/workspaces/:id — Update workspace (plan, limits, status)
// ============================================================================
router.patch('/workspaces/:id', async (req, res) => {
    try {
        const allowedFields = ['plan_tier', 'max_domains', 'subscription_status', 'name'];
        const updates = {};

        for (const field of allowedFields) {
            if (req.body[field] !== undefined) {
                updates[field] = req.body[field];
            }
        }

        if (Object.keys(updates).length === 0) {
            return res.status(400).json({
                error: 'NoFieldsToUpdate',
                message: t('errors.admin.noFieldsToUpdate', req.locale)
            });
        }

        const { data: workspace, error } = await supabaseAdmin
            .from('workspaces')
            .update(updates)
            .eq('id', req.params.id)
            .select()
            .single();

        if (error) throw error;

        return res.json({ success: true, workspace });
    } catch (err) {
        log.error({ err }, 'Update workspace error');
        return res.status(500).json({
            error: 'AdminWorkspaceUpdateFailed',
            message: t('errors.admin.workspaceUpdateFailed', req.locale)
        });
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
            .select('id, url, is_active, last_status, last_checked_at, check_interval, consecutive_failures, workspace_id, group_id, created_at', { count: 'exact' });

        if (status) {
            query = query.eq('last_status', status);
        }

        const { data: domains, count, error } = await query
            .order('created_at', { ascending: false })
            .range(offset, offset + limit - 1);

        if (error) throw error;

        // Get workspace names
        const wsIds = [...new Set((domains || []).map(d => d.workspace_id))];
        const { data: workspaces } = await supabaseAdmin
            .from('workspaces')
            .select('id, name')
            .in('id', wsIds);

        const wsMap = {};
        (workspaces || []).forEach(w => { wsMap[w.id] = w.name; });

        const enriched = (domains || []).map(d => ({
            ...d,
            workspace_name: wsMap[d.workspace_id] || 'Unknown'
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
        log.error({ err }, 'List domains error');
        return res.status(500).json({
            error: 'AdminDomainsFailed',
            message: t('errors.admin.domainsFailed', req.locale)
        });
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
            .select('id, domain_id, workspace_id, type, severity, details, created_at', { count: 'exact' });

        if (type) query = query.eq('type', type);
        if (severity) query = query.eq('severity', severity);

        const { data: incidents, count, error } = await query
            .order('created_at', { ascending: false })
            .range(offset, offset + limit - 1);

        if (error) throw error;

        // Enrich with domain URLs and workspace names
        const domainIds = [...new Set((incidents || []).map(i => i.domain_id))];
        const wsIds = [...new Set((incidents || []).map(i => i.workspace_id))];

        const [{ data: domains }, { data: workspaces }] = await Promise.all([
            supabaseAdmin.from('domains').select('id, url').in('id', domainIds),
            supabaseAdmin.from('workspaces').select('id, name').in('id', wsIds)
        ]);

        const domainMap = {};
        (domains || []).forEach(d => { domainMap[d.id] = d.url; });
        const wsMap = {};
        (workspaces || []).forEach(w => { wsMap[w.id] = w.name; });

        const enriched = (incidents || []).map(i => ({
            ...i,
            domain_url: domainMap[i.domain_id] || 'Unknown',
            workspace_name: wsMap[i.workspace_id] || 'Unknown'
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
        log.error({ err }, 'List incidents error');
        return res.status(500).json({
            error: 'AdminIncidentsFailed',
            message: t('errors.admin.incidentsFailed', req.locale)
        });
    }
});

module.exports = router;
