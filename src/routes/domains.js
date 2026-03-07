'use strict';

const express = require('express');
const { supabaseAdmin } = require('../config/supabase');
const { requireAuth } = require('../middleware/auth');
const { rateLimiter } = require('../middleware/rateLimiter');
const { getPlan } = require('../config/plans');
const { logger } = require('../config/logger');

const log = logger.child({ component: 'domains' });
const router = express.Router();

// All domain routes require authentication + standard rate-limiting
router.use(requireAuth);
router.use(rateLimiter('standard'));

// ============================================================================
// GET /api/domains — List all domains for the authenticated agency
// ============================================================================
router.get('/', async (req, res) => {
    try {
        const { data, error } = await req.userClient
            .from('domains')
            .select(`
                id,
                url,
                is_active,
                last_checked_at,
                last_status,
                ssl_expiry_at,
                baseline_hash,
                baseline_screenshot_url,
                baseline_set_at,
                consecutive_failures,
                created_at,
                client:clients ( id, name )
            `)
            .order('created_at', { ascending: false });

        if (error) throw error;

        return res.status(200).json({ success: true, domains: data });
    } catch (err) {
        log.error({ err }, 'List error');
        return res.status(500).json({ error: 'Failed to fetch domains.' });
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
                client:clients ( id, name, contact_email ),
                incidents:incident_logs (
                    id, type, severity, details, screenshot_url, created_at
                )
            `)
            .eq('id', id)
            .order('created_at', { referencedTable: 'incident_logs', ascending: false })
            .limit(20, { referencedTable: 'incident_logs' })
            .single();

        if (error || !domain) {
            return res.status(404).json({ error: 'Domain not found.' });
        }

        return res.status(200).json({ success: true, domain });
    } catch (err) {
        log.error({ err }, 'Get error');
        return res.status(500).json({ error: 'Failed to fetch domain.' });
    }
});

// ============================================================================
// POST /api/domains — Add a new domain to monitor
// ============================================================================
router.post('/', async (req, res) => {
    try {
        const { client_id, url } = req.body;

        if (!client_id || !url) {
            return res.status(400).json({
                error: 'client_id and url are required.'
            });
        }

        // Validate URL format
        try {
            const parsed = new URL(url);
            if (!['http:', 'https:'].includes(parsed.protocol)) {
                return res.status(400).json({ error: 'Only HTTP/HTTPS URLs are allowed.' });
            }
        } catch {
            return res.status(400).json({ error: 'Invalid URL format.' });
        }

        // Lookup the workspace via membership
        const { data: membership, error: memberErr } = await supabaseAdmin
            .from('memberships')
            .select('workspace_id, workspace:workspaces(id, max_domains, subscription_status, plan_tier)')
            .eq('user_id', req.user.id)
            .limit(1)
            .single();

        if (memberErr || !membership?.workspace) {
            return res.status(403).json({ error: 'Workspace not found.' });
        }

        const workspace = membership.workspace;

        // Gate: reject if subscription is past_due or canceled
        if (['past_due', 'canceled'].includes(workspace.subscription_status)) {
            return res.status(403).json({
                error: 'Your subscription is inactive. Please update your billing to add domains.'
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

        // Insert domain (RLS ensures workspace_id matches)
        const { data: domain, error: insertErr } = await req.userClient
            .from('domains')
            .insert({
                client_id,
                workspace_id: workspace.id,
                url: url.replace(/\/+$/, ''),    // strip trailing slashes
                is_active: true
            })
            .select()
            .single();

        if (insertErr) {
            if (insertErr.code === '23505') {    // unique violation
                return res.status(409).json({ error: 'This domain is already being monitored.' });
            }
            throw insertErr;
        }

        return res.status(201).json({ success: true, domain });
    } catch (err) {
        log.error({ err }, 'Create error');
        return res.status(500).json({ error: 'Failed to add domain.' });
    }
});

// ============================================================================
// PATCH /api/domains/:id — Update domain settings
// ============================================================================
router.patch('/:id', async (req, res) => {
    try {
        const { id } = req.params;
        const allowedFields = ['is_active', 'check_interval', 'url'];
        const updates = {};

        for (const field of allowedFields) {
            if (req.body[field] !== undefined) {
                updates[field] = req.body[field];
            }
        }

        if (Object.keys(updates).length === 0) {
            return res.status(400).json({ error: 'No valid fields to update.' });
        }

        // Enforce min_check_interval from plan config
        if (updates.check_interval !== undefined) {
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
            return res.status(404).json({ error: 'Domain not found.' });
        }

        return res.status(200).json({ success: true, domain });
    } catch (err) {
        log.error({ err }, 'Update error');
        return res.status(500).json({ error: 'Failed to update domain.' });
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

        return res.status(200).json({ success: true, message: 'Domain removed.' });
    } catch (err) {
        log.error({ err }, 'Delete error');
        return res.status(500).json({ error: 'Failed to delete domain.' });
    }
});

module.exports = router;
