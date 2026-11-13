'use strict';

// ============================================================================
// /api/v1 — the public, versioned API (read-only v1)
// ----------------------------------------------------------------------------
// Authenticated by workspace API keys (see middleware/apiKeyAuth). The
// responses are the same shapes the app serves, minus internal-only fields,
// plus an `X-RateLimit-*` story from the shared limiter. v1 is read-only:
// writes stay in the product until a customer asks for write endpoints.
// ============================================================================

const express = require('express');
const { supabaseAdmin } = require('../config/supabase');
const { v1Stack } = require('../middleware/apiKeyAuth');
const { computeUptimeDays, uptimeAverage } = require('../lib/uptime');
const { latencyByDay, uptimeFromChecks, averageUptime, medianResponseMs } = require('../lib/checkStats');
const { scoreForDomain } = require('../lib/integrityScore');
const { logger } = require('../config/logger');

const log = logger.child({ component: 'api-v1' });
const router = express.Router();

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

router.use(...v1Stack());

// ── GET /api/v1/domains — the workspace's monitors ──────────────────────────
router.get('/domains', async (req, res) => {
    try {
        const pageNum = Math.max(1, Math.min(10000, parseInt(req.query.page, 10) || 1));
        const limit = Math.max(1, Math.min(100, parseInt(req.query.limit, 10) || 50));
        const offset = (pageNum - 1) * limit;

        const { data, count, error } = await supabaseAdmin
            .from('domains')
            .select('id, url, is_active, last_status, last_checked_at, ssl_expiry_at, dns_baseline, whois_baseline, created_at', { count: 'exact' })
            .eq('workspace_id', req.workspace.id)
            .order('created_at', { ascending: false })
            .range(offset, offset + limit - 1);

        if (error) throw error;

        const ids = (data || []).map(d => d.id);
        const { data: openIncidents } = ids.length > 0
            ? await supabaseAdmin
                .from('incident_logs')
                .select('domain_id, type, severity, status')
                .in('domain_id', ids)
                .neq('status', 'resolved')
            : { data: [] };
        const byDomain = {};
        for (const inc of openIncidents || []) {
            (byDomain[inc.domain_id] = byDomain[inc.domain_id] || []).push(inc);
        }

        return res.status(200).json({
            data: (data || []).map(({ dns_baseline, whois_baseline, ...d }) => ({
                id: d.id,
                url: d.url,
                isActive: d.is_active,
                status: d.last_status || 'pending',
                lastCheckedAt: d.last_checked_at,
                sslExpiresAt: d.ssl_expiry_at,
                createdAt: d.created_at,
                integrity: {
                    score: scoreForDomain(
                        { ...d, dns_baseline, whois_baseline },
                        byDomain[d.id] || []
                    ).score,
                    version: 1,
                },
            })),
            pagination: { page: pageNum, limit, total: count || 0 },
        });
    } catch (err) {
        log.error({ err }, 'v1 domains error');
        return res.status(500).json({ error: 'Internal Server Error' });
    }
});

// ── GET /api/v1/domains/:id — one monitor + its uptime series ───────────────
router.get('/domains/:id', async (req, res) => {
    try {
        const { id } = req.params;
        if (!UUID_RE.test(id)) {
            return res.status(404).json({ error: 'NotFound' });
        }

        const { data: domain } = await supabaseAdmin
            .from('domains')
            .select('id, url, is_active, last_status, last_checked_at, ssl_expiry_at, dns_baseline, whois_baseline, created_at')
            .eq('id', id)
            .eq('workspace_id', req.workspace.id)
            .maybeSingle();

        if (!domain) {
            return res.status(404).json({ error: 'NotFound' });
        }

        const since = new Date();
        since.setDate(since.getDate() - 30);

        const { data: incidents } = await supabaseAdmin
            .from('incident_logs')
            .select('type, severity, status, created_at, resolved_at')
            .eq('domain_id', id)
            .gte('created_at', since.toISOString())
            .order('created_at', { ascending: true });

        const allInc = incidents || [];

        // Check-outcome series: uptime + latency where coverage exists, the
        // incident-derived series as fallback (domains older than their data).
        const { data: checks } = await supabaseAdmin
            .from('check_results')
            .select('status, response_ms, checked_at')
            .eq('domain_id', id)
            .gte('checked_at', since.toISOString())
            .order('checked_at', { ascending: true });

        const checkDays = uptimeFromChecks(checks || [], 30);
        const covered = checkDays.some(x => x.uptime != null);
        const days = covered
            ? checkDays.map(x => ({ date: x.date, uptime: x.uptime }))
            : computeUptimeDays(allInc.filter(i => i.type === 'downtime'));
        const uptime30d = covered ? averageUptime(checkDays) : uptimeAverage(days);
        const latency = latencyByDay(checks || [], 30);

        // Phase breakdown over the last 24h — the profiling answer ("which
        // phase eats the budget") comes from the series, not a hunch.
        const phaseMedian = (key) => {
            const vals = (checks || [])
                .filter(c => new Date(c.checked_at) >= new Date(Date.now() - 24 * 60 * 60 * 1000) && c[key] != null)
                .map(c => c[key]).sort((a, b) => a - b);
            if (vals.length === 0) return null;
            return vals[Math.floor(vals.length / 2)];
        };
        const phases = {
            httpMs: phaseMedian('http_ms'),
            sslMs: phaseMedian('ssl_ms'),
            pageMs: phaseMedian('page_ms'),
            hashMs: phaseMedian('hash_ms'),
        };

        return res.status(200).json({
            data: {
                id: domain.id,
                url: domain.url,
                isActive: domain.is_active,
                status: domain.last_status || 'pending',
                lastCheckedAt: domain.last_checked_at,
                sslExpiresAt: domain.ssl_expiry_at,
                createdAt: domain.created_at,
                uptime30d,
                uptimeByDay: days.map(({ date, uptime }) => ({ date, uptime })),
                responseTimeMs: medianResponseMs((checks || []).filter(c => new Date(c.checked_at) >= new Date(Date.now() - 24 * 60 * 60 * 1000))),
                latencyByDay: latency.map(({ date, median }) => ({ date, median })),
                phases,
                integrity: {
                    score: scoreForDomain(domain, allInc).score,
                    version: 1,
                },
            },
        });
    } catch (err) {
        log.error({ err }, 'v1 domain error');
        return res.status(500).json({ error: 'Internal Server Error' });
    }
});

// ── GET /api/v1/incidents — incident history (public-safe projection) ───────
router.get('/incidents', async (req, res) => {
    try {
        const pageNum = Math.max(1, Math.min(10000, parseInt(req.query.page, 10) || 1));
        const limit = Math.max(1, Math.min(100, parseInt(req.query.limit, 10) || 50));
        const offset = (pageNum - 1) * limit;

        const VALID_TYPES = ['downtime', 'defacement', 'ssl_expiry', 'ssl_warning', 'dns_change', 'domain_expiry', 'whois_change', 'vulnerable_stack'];
        const VALID_STATUSES = ['open', 'acknowledged', 'resolved'];

        let query = supabaseAdmin
            .from('incident_logs')
            .select('id, type, severity, status, resolution, occurrence_count, created_at, resolved_at, domain:domains ( id, url )', { count: 'exact' })
            .eq('workspace_id', req.workspace.id);

        if (VALID_TYPES.includes(req.query.type)) query = query.eq('type', req.query.type);
        if (VALID_STATUSES.includes(req.query.status)) query = query.eq('status', req.query.status);

        const { data, count, error } = await query
            .order('created_at', { ascending: false })
            .range(offset, offset + limit - 1);

        if (error) throw error;

        return res.status(200).json({
            data: (data || []).map(inc => ({
                id: inc.id,
                type: inc.type,
                severity: inc.severity,
                status: inc.status,
                resolution: inc.resolution,
                occurrenceCount: inc.occurrence_count,
                domainUrl: inc.domain?.url || null,
                createdAt: inc.created_at,
                resolvedAt: inc.resolved_at,
            })),
            pagination: { page: pageNum, limit, total: count || 0 },
        });
    } catch (err) {
        log.error({ err }, 'v1 incidents error');
        return res.status(500).json({ error: 'Internal Server Error' });
    }
});

// ── GET /api/v1/openapi.json — the machine-readable contract ────────────────
router.get('/openapi.json', (_req, res) => {
    res.status(200).json({
        openapi: '3.0.3',
        info: {
            title: 'Sentinel Public API',
            version: '1.0.0',
            description: 'Read-only access to your workspace monitors and incidents. Authenticate with `Authorization: Bearer sk_live_…`.',
        },
        servers: [{ url: '/api/v1' }],
        components: {
            securitySchemes: {
                ApiKey: { type: 'http', scheme: 'bearer', description: 'Workspace API key (sk_live_…)' },
            },
            schemas: {
                Pagination: {
                    type: 'object',
                    properties: {
                        page: { type: 'integer', example: 1 },
                        limit: { type: 'integer', example: 50 },
                        total: { type: 'integer', example: 128 },
                    },
                    required: ['page', 'limit', 'total'],
                },
                Domain: {
                    type: 'object',
                    properties: {
                        id: { type: 'string', format: 'uuid' },
                        url: { type: 'string', example: 'https://acme.example/' },
                        status: { type: 'string', enum: ['healthy', 'down', 'defaced', 'ssl_warning', 'pending'] },
                        uptime30d: { type: 'number', nullable: true, example: 99.8, description: 'Check-derived where series coverage exists; incident-derived fallback' },
                        responseTimeMs: { type: 'integer', nullable: true, example: 180, description: 'Median healthy-check response time over the last 24h' },
                        latencyByDay: { type: 'array', items: { $ref: '#/components/schemas/LatencyDay' } },
                        phases: {
                            type: 'object',
                            nullable: true,
                            description: '24h median per pipeline phase (http/ssl/page/hash) — where the check budget goes',
                            properties: {
                                httpMs: { type: 'integer', nullable: true },
                                sslMs: { type: 'integer', nullable: true },
                                pageMs: { type: 'integer', nullable: true },
                                hashMs: { type: 'integer', nullable: true },
                            },
                        },
                        integrity: { type: 'object', properties: { score: { type: 'integer' }, version: { type: 'integer' } } },
                    },
                },
                LatencyDay: {
                    type: 'object',
                    properties: {
                        date: { type: 'string', example: '2026-11-07' },
                        median: { type: 'integer', nullable: true, example: 180, description: 'Median healthy-check response time in ms; null when no checks ran' },
                    },
                },
                UptimeDay: {
                    type: 'object',
                    properties: {
                        date: { type: 'string', example: '2026-11-07' },
                        uptime: { type: 'number', example: 100 },
                        downtime_minutes: { type: 'integer', example: 0 },
                    },
                },
                Incident: {
                    type: 'object',
                    properties: {
                        id: { type: 'string', format: 'uuid' },
                        type: { type: 'string', enum: ['downtime', 'defacement', 'ssl_expiry', 'ssl_warning', 'dns_change', 'domain_expiry', 'whois_change'] },
                        severity: { type: 'string', enum: ['low', 'medium', 'high', 'critical'] },
                        status: { type: 'string', enum: ['open', 'acknowledged', 'resolved'] },
                        resolution: { type: 'string', nullable: true },
                        occurrence_count: { type: 'integer' },
                        created_at: { type: 'string', format: 'date-time' },
                        resolved_at: { type: 'string', format: 'date-time', nullable: true },
                        domain: { type: 'object', properties: { id: { type: 'string', format: 'uuid' }, url: { type: 'string' } } },
                    },
                },
                Error: {
                    type: 'object',
                    properties: {
                        error: { type: 'string', example: 'Unauthorized' },
                        message: { type: 'string' },
                    },
                    required: ['error'],
                },
            },
            responses: {
                Unauthorized: { description: 'Missing or invalid key', content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } },
                Forbidden: { description: 'Subscription inactive', content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } },
                RateLimited: { description: 'Rate limit exceeded (see Retry-After)', content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } },
            },
        },
        security: [{ ApiKey: [] }],
        paths: {
            '/domains': {
                get: {
                    summary: 'List monitors',
                    parameters: [
                        { name: 'page', in: 'query', schema: { type: 'integer', default: 1 } },
                        { name: 'limit', in: 'query', schema: { type: 'integer', default: 50, maximum: 100 } },
                    ],
                    responses: {
                        '200': {
                            description: 'Paginated monitors',
                            content: { 'application/json': { schema: {
                                type: 'object',
                                properties: { data: { type: 'array', items: { $ref: '#/components/schemas/Domain' } }, pagination: { $ref: '#/components/schemas/Pagination' } },
                                required: ['data', 'pagination'],
                            } } },
                        },
                        '401': { $ref: '#/components/responses/Unauthorized' },
                        '403': { $ref: '#/components/responses/Forbidden' },
                        '429': { $ref: '#/components/responses/RateLimited' },
                    },
                },
            },
            '/domains/{id}': {
                get: {
                    summary: 'One monitor with its 30-day uptime series',
                    parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
                    responses: {
                        '200': {
                            description: 'Monitor with uptime series',
                            content: { 'application/json': { schema: {
                                type: 'object',
                                properties: {
                                    data: {
                                        allOf: [{ $ref: '#/components/schemas/Domain' }],
                                        properties: { uptimeByDay: { type: 'array', items: { $ref: '#/components/schemas/UptimeDay' } } },
                                    },
                                },
                                required: ['data'],
                            } } },
                        },
                        '401': { $ref: '#/components/responses/Unauthorized' },
                        '404': { description: 'Not found' },
                        '429': { $ref: '#/components/responses/RateLimited' },
                    },
                },
            },
            '/incidents': {
                get: {
                    summary: 'Incident history',
                    parameters: [
                        { name: 'page', in: 'query', schema: { type: 'integer', default: 1 } },
                        { name: 'limit', in: 'query', schema: { type: 'integer', default: 50, maximum: 100 } },
                        { name: 'type', in: 'query', schema: { type: 'string', enum: ['downtime', 'defacement', 'ssl_expiry', 'ssl_warning', 'dns_change', 'domain_expiry', 'whois_change'] } },
                        { name: 'status', in: 'query', schema: { type: 'string', enum: ['open', 'acknowledged', 'resolved'] } },
                    ],
                    responses: {
                        '200': {
                            description: 'Paginated incidents',
                            content: { 'application/json': { schema: {
                                type: 'object',
                                properties: { data: { type: 'array', items: { $ref: '#/components/schemas/Incident' } }, pagination: { $ref: '#/components/schemas/Pagination' } },
                                required: ['data', 'pagination'],
                            } } },
                        },
                        '401': { $ref: '#/components/responses/Unauthorized' },
                        '403': { $ref: '#/components/responses/Forbidden' },
                        '429': { $ref: '#/components/responses/RateLimited' },
                    },
                },
            },
        },
    });
});

module.exports = router;
