'use strict';

const express = require('express');
const { supabaseAdmin } = require('../config/supabase');
const { requireAuth } = require('../middleware/auth');
const { requireAdmin } = require('../middleware/adminAuth');
const { rateLimiter } = require('../middleware/rateLimiter');
const { PLANS, getPlan } = require('../config/plans');
const { logger } = require('../config/logger');
const { t } = require('../i18n');
const { auditChange } = require('../lib/audit');

const log = logger.child({ component: 'admin' });
const router = express.Router();

// All admin routes require auth + admin check
router.use(rateLimiter('standard'));
router.use(requireAuth);
router.use(requireAdmin);

// ============================================================================
// GET /api/admin/stats — Platform-wide statistics
// ============================================================================
const DOMAIN_STATUSES = ['pending', 'healthy', 'down', 'defaced', 'ssl_warning'];

function headCount(table) {
    return supabaseAdmin.from(table).select('*', { count: 'exact', head: true });
}

router.get('/stats', async (req, res) => {
    try {
        const oneDayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();

        // Every figure is a head-count over a known enum or an indexed column —
        // no full-table row fetches — and the independent counts run concurrently.
        const [
            totalWorkspaces, activeSubscriptions, trialingWorkspaces,
            totalDomains, activeDomains, totalIncidents, recentIncidents,
            ...statusTotals
        ] = await Promise.all([
            headCount('workspaces'),
            headCount('workspaces').eq('subscription_status', 'active'),
            headCount('workspaces').eq('subscription_status', 'trialing'),
            headCount('domains'),
            headCount('domains').eq('is_active', true),
            headCount('incident_logs'),
            headCount('incident_logs').gte('created_at', oneDayAgo),
            ...DOMAIN_STATUSES.map(s => headCount('domains').eq('last_status', s))
        ]).then(results => results.map(r => {
            if (r.error) throw r.error;
            return r.count;
        }));

        // Plan tier breakdown — tiers come from config, not the table.
        const tiers = Object.keys(require('../config/plans').PLANS);
        const tierCounts = await Promise.all(
            tiers.map(tier => headCount('workspaces').eq('plan_tier', tier)
                .then(r => [tier, r.count || 0]))
        );
        const planBreakdown = Object.fromEntries(tierCounts);

        const statusCounts = {};
        DOMAIN_STATUSES.forEach((s, i) => { statusCounts[s] = statusTotals[i] || 0; });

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
// GET /api/admin/workspaces — List all workspaces (paginated)
// ============================================================================
router.get('/workspaces', async (req, res) => {
    try {
        const page = Math.max(1, parseInt(req.query.page, 10) || 1);
        const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 50));
        const offset = (page - 1) * limit;

        const { data: workspaces, count, error } = await supabaseAdmin
            .from('workspaces')
            .select('id, name, email, subscription_status, plan_tier, max_domains, created_at, updated_at', { count: 'exact' })
            .order('created_at', { ascending: false })
            .range(offset, offset + limit - 1);

        if (error) throw error;

        // Domain counts for just this page: one head-count per workspace,
        // concurrently — never a full scan of the domains table.
        const ids = (workspaces || []).map(w => w.id);
        const counts = await Promise.all(ids.map(id =>
            headCount('domains').eq('workspace_id', id).then(r => [id, r.count || 0])
        ));
        const countMap = Object.fromEntries(counts);

        const enriched = (workspaces || []).map(w => ({
            ...w,
            domain_count: countMap[w.id] || 0
        }));

        return res.json({
            success: true,
            workspaces: enriched,
            pagination: {
                page,
                limit,
                total: count || 0,
                totalPages: Math.ceil((count || 0) / limit)
            }
        });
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
        // Explicit projection: the platform-admin detail view must not carry
        // the workspace's channel credentials or billing identifiers — those
        // belong to the workspace's own settings surface, not this one.
        const { data: workspace, error } = await supabaseAdmin
            .from('workspaces')
            .select('id, name, email, plan_tier, billing_cycle, subscription_status, current_period_start, current_period_end, cancel_at_period_end, locale, created_at')
            .eq('id', req.params.id)
            .single();

        if (error || !workspace) {
            return res.status(404).json({
                error: 'WorkspaceNotFound',
                message: t('errors.admin.workspaceNotFound', req.locale)
            });
        }

        // Independent reads — run concurrently.
        const [{ data: domains }, { data: incidents }, { data: members }] = await Promise.all([
            supabaseAdmin
                .from('domains')
                .select('id, url, is_active, last_status, last_checked_at')
                .eq('workspace_id', workspace.id)
                .order('created_at', { ascending: false })
                .limit(100),
            supabaseAdmin
                .from('incident_logs')
                .select('id, type, severity, created_at, domain_id')
                .eq('workspace_id', workspace.id)
                .order('created_at', { ascending: false })
                .limit(20),
            supabaseAdmin
                .from('memberships')
                .select('id, user_id, role, created_at')
                .eq('workspace_id', workspace.id)
        ]);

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
const WORKSPACE_STATUSES = ['trialing', 'active', 'past_due', 'canceled'];

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

router.patch('/workspaces/:id', async (req, res) => {
    try {
        if (!UUID_RE.test(req.params.id)) {
            return res.status(404).json({
                error: 'WorkspaceNotFound',
                message: t('errors.admin.workspaceNotFound', req.locale)
            });
        }

        const allowedFields = ['plan_tier', 'max_domains', 'subscription_status', 'name'];
        const updates = {};

        for (const field of allowedFields) {
            if (req.body[field] !== undefined) {
                updates[field] = req.body[field];
            }
        }

        // Validate against the enums the schema CHECK constraints enforce anyway —
        // a bogus plan_tier here breaks getPlan() lookups and domain limits later.
        if (updates.plan_tier !== undefined && !getPlan(updates.plan_tier)) {
            return res.status(400).json({
                error: 'InvalidPlanTier',
                message: t('errors.admin.invalidPlanTier', req.locale, { tiers: Object.keys(PLANS).join(', ') })
            });
        }
        if (updates.subscription_status !== undefined) {
            if (!WORKSPACE_STATUSES.includes(updates.subscription_status)) {
                return res.status(400).json({
                    error: 'InvalidSubscriptionStatus',
                    message: t('errors.admin.invalidSubscriptionStatus', req.locale, { statuses: WORKSPACE_STATUSES.join(', ') })
                });
            }
        }
        if (updates.max_domains !== undefined) {
            const max = Number(updates.max_domains);
            if (!Number.isInteger(max) || max < 1 || max > 10000) {
                return res.status(400).json({
                    error: 'InvalidMaxDomains',
                    message: t('errors.admin.invalidMaxDomains', req.locale)
                });
            }
            updates.max_domains = max;
        }
        if (updates.name !== undefined) {
            if (typeof updates.name !== 'string' || !updates.name.trim()) {
                return res.status(400).json({
                    error: 'InvalidName',
                    message: t('errors.admin.invalidName', req.locale)
                });
            }
            updates.name = updates.name.trim();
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

        // A platform-admin plan/subscription flip is the highest-value state
        // change in the product — it is exactly what the audit log exists for.
        auditChange('workspaces', req.params.id, 'UPDATE', { updates }, req.user.id, req.params.id);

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

        // Whitelist filter values (same discipline as /api/incidents): unknown
        // values are ignored rather than passed to PostgREST.
        const VALID_STATUSES = ['pending', 'healthy', 'down', 'defaced', 'ssl_warning'];
        const status = VALID_STATUSES.includes(req.query.status) ? req.query.status : null;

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

        const VALID_TYPES = ['downtime', 'defacement', 'ssl_expiry', 'ssl_warning', 'dns_change', 'domain_expiry', 'whois_change', 'vulnerable_stack'];
        const VALID_SEVERITIES = ['low', 'medium', 'high', 'critical'];
        const type = VALID_TYPES.includes(req.query.type) ? req.query.type : null;
        const severity = VALID_SEVERITIES.includes(req.query.severity) ? req.query.severity : null;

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
