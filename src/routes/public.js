'use strict';

// ============================================================================
// Public status pages — the agency's client-facing surface
// ----------------------------------------------------------------------------
// One unauthenticated endpoint answering from a slug, and the workspace-scoped
// CRUD the Settings editor uses. The public response is a strict field
// allowlist: current status, uptime series, and incident type/severity/dates —
// never incident details, screenshots, workspace internals, or ids beyond the
// domain's. Whatever is added to this route later must keep that property.
// ============================================================================

const express = require('express');
const { supabaseAdmin } = require('../config/supabase');
const { requireAuth, requireWorkspace, requireRole } = require('../middleware/auth');
const { rateLimiter } = require('../middleware/rateLimiter');
const { computeUptimeDays, uptimeAverage } = require('../lib/uptime');
const { scoreForDomain } = require('../lib/integrityScore');
const { logger } = require('../config/logger');
const { t } = require('../i18n');

const log = logger.child({ component: 'status-pages' });
const router = express.Router();

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SLUG_RE = /^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$/;
const UPTIME_DAYS = 30;
const PUBLIC_INCIDENT_DAYS = 90;

// ── Public endpoint ─────────────────────────────────────────────────────────

router.get('/public/status/:slug', rateLimiter('standard', 'public-status'), async (req, res) => {
    try {
        const { slug } = req.params;
        if (!SLUG_RE.test(slug)) {
            return res.status(404).json({ error: 'NotFound' });
        }

        const { data: page } = await supabaseAdmin
            .from('status_pages')
            .select('id, workspace_id, slug, title, domain_ids')
            .eq('slug', slug)
            .eq('published', true)
            .maybeSingle();

        if (!page) {
            return res.status(404).json({ error: 'NotFound' });
        }

        // Domain selection: an empty array means "every active domain".
        let domainQuery = supabaseAdmin
            .from('domains')
            .select('id, url, last_status, last_checked_at, is_active, ssl_expiry_at, dns_baseline, whois_baseline')
            .eq('workspace_id', page.workspace_id)
            .eq('is_active', true)
            .order('url');
        if (page.domain_ids && page.domain_ids.length > 0) {
            domainQuery = domainQuery.in('id', page.domain_ids);
        }
        const { data: domains } = await domainQuery;
        const domainList = domains || [];

        const since = new Date();
        since.setDate(since.getDate() - UPTIME_DAYS);

        const since90 = new Date();
        since90.setDate(since90.getDate() - PUBLIC_INCIDENT_DAYS);

        const domainIds = domainList.map(d => d.id);

        // Maintenance windows + subscriber count ride along for the banner.
        const { data: windows } = await supabaseAdmin
            .from('maintenance_windows')
            .select('name, recurrence, starts_at, ends_at, start_time, end_time, timezone')
            .eq('workspace_id', page.workspace_id)
            .eq('is_active', true);

        // Incidents + uptime history in parallel — both public-safe projections.
        const [incidentsRes, uptimeRes] = await Promise.all([
            domainIds.length > 0
                ? supabaseAdmin
                    .from('incident_logs')
                    .select('type, severity, status, created_at, resolved_at, domain_id')
                    .in('domain_id', domainIds)
                    .gte('created_at', since90.toISOString())
                    .order('created_at', { ascending: false })
                    .limit(100)
                : Promise.resolve({ data: [] }),
            domainIds.length > 0
                ? supabaseAdmin
                    .from('incident_logs')
                    .select('created_at, resolved_at, domain_id')
                    .in('domain_id', domainIds)
                    .eq('type', 'downtime')
                    .gte('created_at', since.toISOString())
                    .order('created_at', { ascending: true })
                : Promise.resolve({ data: [] }),
        ]);

        const domainUrl = Object.fromEntries(domainList.map(d => [d.id, d.url]));

        // Per-domain uptime series from the shared implementation.
        const incidentsByDomain = {};
        for (const inc of uptimeRes.data || []) {
            (incidentsByDomain[inc.domain_id] = incidentsByDomain[inc.domain_id] || []).push(inc);
        }

        const allByDomain = {};
        for (const inc of incidentsRes.data || []) {
            (allByDomain[inc.domain_id] = allByDomain[inc.domain_id] || []).push(inc);
        }

        const domainStatuses = domainList.map(d => {
            const days = computeUptimeDays(incidentsByDomain[d.id] || []);
            return {
                id: d.id,
                url: d.url,
                status: d.last_status || 'pending',
                lastCheckedAt: d.last_checked_at,
                uptime30d: uptimeAverage(days),
                uptimeByDay: days.map(({ date, uptime }) => ({ date, uptime })),
                integrity: {
                    score: scoreForDomain(d, allByDomain[d.id] || []).score,
                    version: 1,
                },
            };
        });

        // Integrity per domain: 90-day incidents (all types) are exactly the
        // open-incident + change-detection inputs the score needs.
        // Public-safe incidents: no details, no screenshots, no internal ids.
        const incidents = (incidentsRes.data || []).map(inc => ({
            domainUrl: domainUrl[inc.domain_id] || null,
            type: inc.type,
            severity: inc.severity,
            status: inc.status,
            createdAt: inc.created_at,
            resolvedAt: inc.resolved_at,
        }));

        const openCount = incidents.filter(i => i.status !== 'resolved').length;

        res.set('Cache-Control', 'public, max-age=30');

        return res.status(200).json({
            page: { slug: page.slug, title: page.title || null },
            generatedAt: new Date().toISOString(),
            summary: {
                overall: openCount > 0 || domainStatuses.some(d => d.status === 'down' || d.status === 'defaced')
                    ? 'degraded'
                    : 'operational',
                openIncidents: openCount,
            },
            domains: domainStatuses,
            incidents,
            maintenance: (windows || []).map(w => ({
                name: w.name,
                recurrence: w.recurrence,
                startsAt: w.starts_at,
                endsAt: w.ends_at,
                startTime: w.start_time,
                endTime: w.end_time,
                timezone: w.timezone,
            })),
        });
    } catch (err) {
        log.error({ err, slug: req.params.slug }, 'Public status page error');
        return res.status(500).json({ error: 'Internal Server Error' });
    }
});

// ── Subscribe — visitors opt in to incident notifications (email v1) ───────
// Rate limited strictly (public write surface); duplicates are a silent
// success so the endpoint cannot be used to enumerate existing subscribers.
router.post('/public/status/:slug/subscribe', rateLimiter('strict', 'public-subscribe'), async (req, res) => {
    try {
        const { slug } = req.params;
        if (!SLUG_RE.test(slug)) return res.status(404).json({ error: 'NotFound' });

        const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
        const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        if (!email || email.length > 255 || !EMAIL_RE.test(email)) {
            return res.status(400).json({
                error: 'InvalidEmail',
                message: t('errors.statusPage.invalidSubscribeEmail', req.locale)
            });
        }

        const { data: page } = await supabaseAdmin
            .from('status_pages')
            .select('id')
            .eq('slug', slug)
            .eq('published', true)
            .maybeSingle();

        if (!page) return res.status(404).json({ error: 'NotFound' });

        // Duplicate-safe: re-subscribing is a success (no enumeration).
        const { error } = await supabaseAdmin
            .from('status_page_subscribers')
            .upsert({ status_page_id: page.id, email }, { onConflict: 'status_page_id,email' });

        if (error) throw error;

        return res.status(200).json({ success: true });
    } catch (err) {
        log.error({ err, slug: req.params.slug }, 'Status subscribe error');
        return res.status(500).json({ error: 'Internal Server Error' });
    }
});

// ── Workspace-scoped CRUD (the Settings editor) ─────────────────────────────

router.use('/status-page', requireAuth);
router.use('/status-page', requireWorkspace);

router.get('/status-page', rateLimiter('standard'), async (req, res) => {
    try {
        const { data } = await supabaseAdmin
            .from('status_pages')
            .select('slug, title, published, domain_ids')
            .eq('workspace_id', req.workspace.id)
            .maybeSingle();

        // The editor needs the workspace's domains to pick from.
        const { data: domains } = await supabaseAdmin
            .from('domains')
            .select('id, url, is_active')
            .eq('workspace_id', req.workspace.id)
            .order('url');

        return res.status(200).json({
            statusPage: data || null,
            domains: (domains || []).map(d => ({ id: d.id, url: d.url, isActive: d.is_active })),
        });
    } catch (err) {
        log.error({ err }, 'Status page fetch error');
        return res.status(500).json({
            error: 'StatusPageFetchFailed',
            message: t('errors.statusPage.fetchFailed', req.locale)
        });
    }
});

router.put('/status-page', rateLimiter('strict', 'status-page'), requireRole('owner', 'admin'), async (req, res) => {
    try {
        const { slug, title, published, domain_ids } = req.body || {};

        if (slug !== undefined && !SLUG_RE.test(String(slug))) {
            return res.status(400).json({
                error: 'InvalidSlug',
                message: t('errors.statusPage.invalidSlug', req.locale)
            });
        }
        if (domain_ids !== undefined) {
            if (!Array.isArray(domain_ids) || !domain_ids.every(id => UUID_RE.test(id))) {
                return res.status(400).json({
                    error: 'InvalidDomainIds',
                    message: t('errors.statusPage.invalidDomainIds', req.locale)
                });
            }
        }

        const patch = { updated_at: new Date().toISOString() };
        if (slug !== undefined) patch.slug = String(slug);
        if (title !== undefined) patch.title = typeof title === 'string' ? title.trim().slice(0, 120) : '';
        if (published !== undefined) patch.published = Boolean(published);
        if (domain_ids !== undefined) patch.domain_ids = domain_ids;

        const { data: page, error } = await supabaseAdmin
            .from('status_pages')
            .upsert({ workspace_id: req.workspace.id, ...patch }, { onConflict: 'workspace_id' })
            .select('slug, title, published, domain_ids')
            .single();

        if (error) {
            // A duplicate slug is the one realistic write failure: the slug is
            // globally unique across every workspace's public page.
            if (error.code === '23505') {
                return res.status(409).json({
                    error: 'SlugTaken',
                    message: t('errors.statusPage.slugTaken', req.locale)
                });
            }
            throw error;
        }

        log.info({ workspaceId: req.workspace.id, slug: page.slug, published: page.published }, 'Status page saved');

        return res.status(200).json({ statusPage: page });
    } catch (err) {
        log.error({ err }, 'Status page save error');
        return res.status(500).json({
            error: 'StatusPageSaveFailed',
            message: t('errors.statusPage.saveFailed', req.locale)
        });
    }
});

module.exports = router;
