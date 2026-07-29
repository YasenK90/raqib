'use strict';

const express = require('express');
const { requireAuth, requireWorkspace } = require('../middleware/auth');
const { rateLimiter } = require('../middleware/rateLimiter');
const { logger } = require('../config/logger');
const { t } = require('../i18n');

const log = logger.child({ component: 'groups' });
const router = express.Router();

// All group routes require authentication + workspace + standard rate-limiting
router.use(requireAuth);
router.use(requireWorkspace);
router.use(rateLimiter('standard'));

// ============================================================================
// GET /api/groups — List all groups in the authenticated workspace
// ============================================================================
router.get('/', async (req, res) => {
    try {
        const { data, error } = await req.userClient
            .from('groups')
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

        // Add domain count to each group
        const groups = (data || []).map(g => ({
            ...g,
            domain_count: g.domains?.length || 0,
            domains: undefined    // strip the raw join
        }));

        return res.status(200).json({ success: true, groups });
    } catch (err) {
        log.error({ err }, 'List error');
        return res.status(500).json({
            error: 'GroupsFetchFailed',
            message: t('errors.groups.fetchFailed', req.locale)
        });
    }
});

// ============================================================================
// GET /api/groups/:id — Get a single group with its domains
// ============================================================================
router.get('/:id', async (req, res) => {
    try {
        const { id } = req.params;

        const { data: group, error } = await req.userClient
            .from('groups')
            .select(`
                *,
                domains:domains (
                    id, url, is_active, last_status, last_checked_at, ssl_expiry_at
                )
            `)
            .eq('id', id)
            .single();

        if (error || !group) {
            return res.status(404).json({ error: 'Group not found.' });
        }

        return res.status(200).json({ success: true, group });
    } catch (err) {
        log.error({ err }, 'Get error');
        return res.status(500).json({ error: 'Failed to fetch group.' });
    }
});

// ============================================================================
// POST /api/groups — Create a new group
// ============================================================================
router.post('/', async (req, res) => {
    try {
        const { name, contact_email, contact_phone, notes } = req.body;

        if (!name || typeof name !== 'string' || name.trim().length === 0 || name.length > 255) {
            return res.status(400).json({ error: 'Group name is required (max 255 characters).' });
        }
        if (contact_email && (typeof contact_email !== 'string' || contact_email.length > 255)) {
            return res.status(400).json({ error: 'Email must be 255 characters or fewer.' });
        }
        if (contact_phone && (typeof contact_phone !== 'string' || contact_phone.length > 30)) {
            return res.status(400).json({ error: 'Phone must be 30 characters or fewer.' });
        }
        if (notes && (typeof notes !== 'string' || notes.length > 5000)) {
            return res.status(400).json({ error: 'Notes must be 5000 characters or fewer.' });
        }

        const { data: group, error: insertErr } = await req.userClient
            .from('groups')
            .insert({
                workspace_id: req.workspace.id,
                name: name.trim(),
                contact_email: contact_email?.trim() || null,
                contact_phone: contact_phone?.trim() || null,
                notes: notes || null
            })
            .select()
            .single();

        if (insertErr) throw insertErr;

        return res.status(201).json({ success: true, group });
    } catch (err) {
        log.error({ err }, 'Create error');
        return res.status(500).json({ error: 'Failed to create group.' });
    }
});

// ============================================================================
// PATCH /api/groups/:id — Update a group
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

        // Validate field lengths (same constraints as POST)
        if (updates.name !== undefined) {
            if (typeof updates.name !== 'string' || updates.name.trim().length === 0 || updates.name.length > 255) {
                return res.status(400).json({ error: 'Group name is required (max 255 characters).' });
            }
            updates.name = updates.name.trim();
        }
        if (updates.contact_email !== undefined && updates.contact_email !== null) {
            if (typeof updates.contact_email !== 'string' || updates.contact_email.length > 255) {
                return res.status(400).json({ error: 'Email must be 255 characters or fewer.' });
            }
            updates.contact_email = updates.contact_email.trim() || null;
        }
        if (updates.contact_phone !== undefined && updates.contact_phone !== null) {
            if (typeof updates.contact_phone !== 'string' || updates.contact_phone.length > 30) {
                return res.status(400).json({ error: 'Phone must be 30 characters or fewer.' });
            }
            updates.contact_phone = updates.contact_phone.trim() || null;
        }
        if (updates.notes !== undefined && updates.notes !== null) {
            if (typeof updates.notes !== 'string' || updates.notes.length > 5000) {
                return res.status(400).json({ error: 'Notes must be 5000 characters or fewer.' });
            }
        }

        const { data: group, error } = await req.userClient
            .from('groups')
            .update(updates)
            .eq('id', id)
            .select()
            .single();

        if (error || !group) {
            return res.status(404).json({ error: 'Group not found.' });
        }

        return res.status(200).json({ success: true, group });
    } catch (err) {
        log.error({ err }, 'Update error');
        return res.status(500).json({ error: 'Failed to update group.' });
    }
});

// ============================================================================
// DELETE /api/groups/:id — Delete a group (its domains become ungrouped)
// ============================================================================
router.delete('/:id', async (req, res) => {
    try {
        const { id } = req.params;

        const { error } = await req.userClient
            .from('groups')
            .delete()
            .eq('id', id);

        if (error) throw error;

        return res.status(200).json({ success: true, message: 'Group removed.' });
    } catch (err) {
        log.error({ err }, 'Delete error');
        return res.status(500).json({ error: 'Failed to delete group.' });
    }
});

module.exports = router;
