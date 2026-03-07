'use strict';

const express = require('express');
const { supabaseAdmin } = require('../config/supabase');
const { requireAuth } = require('../middleware/auth');
const { rateLimiter } = require('../middleware/rateLimiter');
const { logger } = require('../config/logger');

const log = logger.child({ component: 'clients' });
const router = express.Router();

// All client routes require authentication + standard rate-limiting
router.use(requireAuth);
router.use(rateLimiter('standard'));

// ============================================================================
// GET /api/clients — List all clients for the authenticated agency
// ============================================================================
router.get('/', async (req, res) => {
    try {
        const { data, error } = await req.userClient
            .from('clients')
            .select(`
                id,
                name,
                contact_email,
                contact_phone,
                notes,
                created_at,
                domains:domains ( id )
            `)
            .order('created_at', { ascending: false });

        if (error) throw error;

        // Add domain count to each client
        const clients = (data || []).map(c => ({
            ...c,
            domain_count: c.domains?.length || 0,
            domains: undefined    // strip the raw join
        }));

        return res.status(200).json({ success: true, clients });
    } catch (err) {
        log.error({ err }, 'List error');
        return res.status(500).json({ error: 'Failed to fetch clients.' });
    }
});

// ============================================================================
// GET /api/clients/:id — Get a single client with their domains
// ============================================================================
router.get('/:id', async (req, res) => {
    try {
        const { id } = req.params;

        const { data: client, error } = await req.userClient
            .from('clients')
            .select(`
                *,
                domains:domains (
                    id, url, is_active, last_status, last_checked_at, ssl_expiry_at
                )
            `)
            .eq('id', id)
            .single();

        if (error || !client) {
            return res.status(404).json({ error: 'Client not found.' });
        }

        return res.status(200).json({ success: true, client });
    } catch (err) {
        log.error({ err }, 'Get error');
        return res.status(500).json({ error: 'Failed to fetch client.' });
    }
});

// ============================================================================
// POST /api/clients — Create a new client
// ============================================================================
router.post('/', async (req, res) => {
    try {
        const { name, contact_email, contact_phone, notes } = req.body;

        if (!name) {
            return res.status(400).json({ error: 'Client name is required.' });
        }

        // Get workspace ID via membership
        const { data: membership, error: memberErr } = await supabaseAdmin
            .from('memberships')
            .select('workspace_id')
            .eq('user_id', req.user.id)
            .limit(1)
            .single();

        if (memberErr || !membership) {
            return res.status(403).json({ error: 'Workspace not found.' });
        }

        const { data: client, error: insertErr } = await req.userClient
            .from('clients')
            .insert({
                workspace_id: membership.workspace_id,
                name,
                contact_email: contact_email || null,
                contact_phone: contact_phone || null,
                notes: notes || null
            })
            .select()
            .single();

        if (insertErr) throw insertErr;

        return res.status(201).json({ success: true, client });
    } catch (err) {
        log.error({ err }, 'Create error');
        return res.status(500).json({ error: 'Failed to create client.' });
    }
});

// ============================================================================
// PATCH /api/clients/:id — Update a client
// ============================================================================
router.patch('/:id', async (req, res) => {
    try {
        const { id } = req.params;
        const allowedFields = ['name', 'contact_email', 'contact_phone', 'notes'];
        const updates = {};

        for (const field of allowedFields) {
            if (req.body[field] !== undefined) {
                updates[field] = req.body[field];
            }
        }

        if (Object.keys(updates).length === 0) {
            return res.status(400).json({ error: 'No valid fields to update.' });
        }

        const { data: client, error } = await req.userClient
            .from('clients')
            .update(updates)
            .eq('id', id)
            .select()
            .single();

        if (error || !client) {
            return res.status(404).json({ error: 'Client not found.' });
        }

        return res.status(200).json({ success: true, client });
    } catch (err) {
        log.error({ err }, 'Update error');
        return res.status(500).json({ error: 'Failed to update client.' });
    }
});

// ============================================================================
// DELETE /api/clients/:id — Delete a client (cascades to their domains)
// ============================================================================
router.delete('/:id', async (req, res) => {
    try {
        const { id } = req.params;

        const { error } = await req.userClient
            .from('clients')
            .delete()
            .eq('id', id);

        if (error) throw error;

        return res.status(200).json({ success: true, message: 'Client removed.' });
    } catch (err) {
        log.error({ err }, 'Delete error');
        return res.status(500).json({ error: 'Failed to delete client.' });
    }
});

module.exports = router;
