'use strict';

const express = require('express');
const { requireAuth } = require('../middleware/auth');
const { rateLimiter } = require('../middleware/rateLimiter');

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
                consecutive_failures,
                created_at,
                client:clients ( id, name )
            `)
            .order('created_at', { ascending: false });

        if (error) throw error;

        return res.status(200).json({ success: true, domains: data });
    } catch (err) {
        console.error('[Domains] List error:', err.message);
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
        console.error('[Domains] Get error:', err.message);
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

        // Lookup the agency_id from the authenticated user's agency
        const { data: agency, error: agencyErr } = await req.userClient
            .from('agencies')
            .select('id, max_domains')
            .single();

        if (agencyErr || !agency) {
            return res.status(403).json({ error: 'Agency not found.' });
        }

        // Check domain limit
        const { count, error: countErr } = await req.userClient
            .from('domains')
            .select('id', { count: 'exact', head: true })
            .eq('agency_id', agency.id);

        if (!countErr && count >= agency.max_domains) {
            return res.status(403).json({
                error: `Domain limit reached (${agency.max_domains}). Upgrade your plan.`
            });
        }

        // Insert domain (RLS ensures agency_id matches)
        const { data: domain, error: insertErr } = await req.userClient
            .from('domains')
            .insert({
                client_id,
                agency_id: agency.id,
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
        console.error('[Domains] Create error:', err.message);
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
        console.error('[Domains] Update error:', err.message);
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
        console.error('[Domains] Delete error:', err.message);
        return res.status(500).json({ error: 'Failed to delete domain.' });
    }
});

module.exports = router;
