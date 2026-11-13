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

const crypto = require('crypto');
const express = require('express');
const nodemailer = require('nodemailer');
const { supabaseAdmin } = require('../config/supabase');
const { requireAuth, requireWorkspace, requireRole } = require('../middleware/auth');
const { rateLimiter } = require('../middleware/rateLimiter');
const { computeUptimeDays, uptimeAverage } = require('../lib/uptime');
const { latencyByDay, uptimeFromChecks, averageUptime, medianResponseMs } = require('../lib/checkStats');
const { scoreForDomain } = require('../lib/integrityScore');
const { verifyDomainOwnership } = require('../lib/domainVerify');
const { verifyUnsubscribe } = require('../lib/subscribeLinks');
const { logger } = require('../config/logger');
const { t } = require('../i18n');

const log = logger.child({ component: 'status-pages' });
const router = express.Router();

function escapeHtml(value) {
    return String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function hashToken(raw) {
    return crypto.createHash('sha256').update(raw, 'utf8').digest('hex');
}

// The roster is PII the workspace legitimately owns but shouldn't re-expose
// in full through the editor — mask emails (`a***@corp.com`) and numbers.
function maskEmail(email) {
    const [local, domain] = String(email).split('@');
    if (!domain) return '***';
    return `${local.slice(0, 1)}***@${domain}`;
}

function maskNumber(num) {
    const raw = String(num || '');
    return raw.length <= 4 ? '***' : `***${raw.slice(-4)}`;
}

// Confirmation mails are low-volume (one per subscribe) — a per-call
// transport mirrors pdfReport's pattern.
const mailer = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: parseInt(process.env.SMTP_PORT, 10) || 587,
    secure: false,
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 20000,
    auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
});

async function pageTitle(page) {
    return page.title || page.slug;
}

async function sendConfirmationEmail({ to, slug, title, confirmUrl }) {
    if (!process.env.SMTP_HOST) {
        log.warn({ to, slug }, 'SMTP not configured — confirmation email skipped');
        return;
    }
    await mailer.sendMail({
        from: process.env.SMTP_FROM || process.env.SMTP_USER,
        to,
        subject: `Confirm your subscription — ${title}`,
        html: `<div style="font-family:Arial,sans-serif;max-width:560px;margin:0 auto">
            <h2 style="color:#1a1a2e">Confirm your subscription</h2>
            <p>You asked to receive incident notifications for <strong>${escapeHtml(title)}</strong>.</p>
            <p><a href="${confirmUrl}" style="display:inline-block;padding:10px 20px;background:#b98331;color:#fff;text-decoration:none;border-radius:4px">Confirm subscription</a></p>
            <p style="color:#94a3b8;font-size:12px">If you didn't request this, ignore this email — you won't be notified.</p>
        </div>`,
    });
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SLUG_RE = /^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$/;
// A custom domain: lowercase hostname, at least one dot, no scheme/path.
const CUSTOM_DOMAIN_RE = /^(?!-)[a-z0-9-]{1,63}(\.[a-z0-9-]{1,63})+$/;

function getAppHost() {
    return (process.env.APP_DOMAIN || '').replace(/^https?:\/\//, '').replace(/\.$/, '').toLowerCase();
}
const UPTIME_DAYS = 30;
const PUBLIC_INCIDENT_DAYS = 90;

// ── Public endpoint ─────────────────────────────────────────────────────────

// GET /api/public/domain-check?domain=… — Caddy on_demand_tls ask endpoint.
// 200 = a published page owns this verified domain (issue the certificate);
// 403 = do not. Deliberately unauthenticated (Caddy calls it pre-TLS) and
// cheap: one indexed lookup, no joins.
router.get('/public/domain-check', rateLimiter('strict', 'domain-check'), async (req, res) => {
    try {
        const domain = String(req.query.domain || '').toLowerCase().replace(/\.$/, '');
        if (!CUSTOM_DOMAIN_RE.test(domain)) return res.status(403).json({ error: 'Forbidden' });

        const { data } = await supabaseAdmin
            .from('status_pages')
            .select('id')
            .eq('custom_domain', domain)
            .eq('published', true)
            .not('custom_domain_verified_at', 'is', null)
            .maybeSingle();

        return data ? res.status(200).json({ ok: true }) : res.status(403).json({ error: 'Forbidden' });
    } catch (err) {
        log.error({ err }, 'Domain-check error');
        return res.status(403).json({ error: 'Forbidden' });
    }
});

// ── Shared public payload builder ───────────────────────────────────────────
// Both public surfaces (by-slug and by-host) render from the same SPA
// component, so their payloads must stay shape-identical: curation filter,
// uptime series, maintenance windows, integrity — everything added to one
// surface is added here, once. Strict allowlist: nothing workspace-internal
// (no ids beyond the domain's, no screenshots, no subscriber data).
async function buildPublicStatusPayload(page) {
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

    // Maintenance windows ride along for the banner.
    const { data: windows } = await supabaseAdmin
        .from('maintenance_windows')
        .select('name, recurrence, starts_at, ends_at, start_time, end_time, timezone')
        .eq('workspace_id', page.workspace_id)
        .eq('is_active', true);

    // Incidents + uptime history in parallel — both public-safe projections.
    const checkRes = domainIds.length > 0
        ? await supabaseAdmin
            .from('check_results')
            .select('domain_id, status, response_ms, checked_at')
            .in('domain_id', domainIds)
            .gte('checked_at', since.toISOString())
            .order('checked_at', { ascending: true })
        : Promise.resolve({ data: [] });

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

    const checksByDomain = {};
    for (const row of checkRes.data || []) {
        (checksByDomain[row.domain_id] = checksByDomain[row.domain_id] || []).push(row);
    }

    const domainStatuses = domainList.map(d => {
        const checks = checksByDomain[d.id] || [];
        // Uptime from the check series where coverage exists (missing days =
        // null, not 100); the incident-derived series stays the fallback for
        // domains older than their series.
        const checkDays = uptimeFromChecks(checks, UPTIME_DAYS);
        const covered = checkDays.some(x => x.uptime != null);
        // Null days pass through — the bar renders them as "no data" (the
        // pending color), never as a fabricated 100%.
        const days = covered
            ? checkDays.map(x => ({ date: x.date, uptime: x.uptime }))
            : computeUptimeDays(incidentsByDomain[d.id] || []);
        return {
            id: d.id,
            url: d.url,
            status: d.last_status || 'pending',
            lastCheckedAt: d.last_checked_at,
            uptime30d: covered ? averageUptime(checkDays) : uptimeAverage(days),
            uptimeByDay: days.map(({ date, uptime }) => ({ date, uptime })),
            // Performance stats (Better Stack-style): 24h median + daily
            // medians. The 24h median reads the freshest 24h of the series.
            responseTimeMs: medianResponseMs(
                checks.filter(c => new Date(c.checked_at) >= new Date(Date.now() - 24 * 60 * 60 * 1000))
            ),
            responseByDay: latencyByDay(checks, UPTIME_DAYS)
                .map(({ date, median }) => ({ date, median })),
            integrity: {
                score: scoreForDomain(d, allByDomain[d.id] || []).score,
                version: 1,
            },
        };
    });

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

    return {
        page: { slug: page.slug, title: page.title || page.slug },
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
    };
}

// GET /api/public/status/:slug — the canonical surface at /status/:slug.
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

        res.set('Cache-Control', 'public, max-age=30');
        return res.status(200).json(await buildPublicStatusPayload(page));
    } catch (err) {
        log.error({ err, slug: req.params.slug }, 'Public status page error');
        return res.status(500).json({ error: 'Internal Server Error' });
    }
});
// GET /api/public/status/by-host/:hostname — custom-domain variant of the
// by-slug route (the SPA on a custom hostname calls this; the path is '/').
// Same payload builder, same rate limiter, same allowlist — only the page
// lookup differs: published AND DNS-verified, resolved by custom_domain.
router.get('/public/status/by-host/:hostname', rateLimiter('standard', 'public-status'), async (req, res) => {
    try {
        const hostname = String(req.params.hostname || '').toLowerCase().replace(/\.$/, '');
        if (!CUSTOM_DOMAIN_RE.test(hostname)) return res.status(404).json({ error: 'NotFound' });

        const { data: page } = await supabaseAdmin
            .from('status_pages')
            .select('id, workspace_id, slug, title, domain_ids')
            .eq('custom_domain', hostname)
            .eq('published', true)
            .not('custom_domain_verified_at', 'is', null)
            .maybeSingle();

        if (!page) return res.status(404).json({ error: 'NotFound' });

        res.set('Cache-Control', 'public, max-age=30');
        return res.status(200).json(await buildPublicStatusPayload(page));
    } catch (err) {
        log.error({ err, host: req.params.hostname }, 'Status by-host error');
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

        // Optional WhatsApp number as a second channel (migration 26).
        // Normalised to digits with an optional leading +; empty string means
        // "no number". Confirmed via the same email double opt-in — no
        // WhatsApp-side handshake in v1.
        let whatsappNumber = null;
        if (req.body?.whatsapp_number !== undefined && req.body.whatsapp_number !== null && req.body.whatsapp_number !== '') {
            const raw = String(req.body.whatsapp_number).replace(/[\s()-]/g, '');
            if (!/^\+?\d{8,15}$/.test(raw)) {
                return res.status(400).json({
                    error: 'InvalidWhatsappNumber',
                    message: t('errors.statusPage.invalidWhatsappNumber', req.locale)
                });
            }
            whatsappNumber = raw;
        }

        const { data: page } = await supabaseAdmin
            .from('status_pages')
            .select('id')
            .eq('slug', slug)
            .eq('published', true)
            .maybeSingle();

        if (!page) return res.status(404).json({ error: 'NotFound' });

        // Double opt-in: store dormant + send the confirmation link. The
        // token is a one-time credential (sha256 at rest, migration-09 pattern).
        const confirmToken = crypto.randomBytes(24).toString('hex');
        const unsubscribeToken = crypto.randomBytes(24).toString('hex');

        const { error } = await supabaseAdmin
            .from('status_page_subscribers')
            .upsert({
                status_page_id: page.id,
                email,
                confirmed_at: null,
                // The emailed confirm credential is persisted (sha256, migration
                // 28) — without this the confirmation link could never match.
                confirm_token_hash: hashToken(confirmToken),
                unsubscribe_token: hashToken(unsubscribeToken),
                whatsapp_number: whatsappNumber,
            }, { onConflict: 'status_page_id,email' });

        if (error) throw error;

        await sendConfirmationEmail({
            to: email,
            slug,
            title: pageTitle(page),
            confirmUrl: `${process.env.FRONTEND_URL || ''}/status/${slug}/confirm?token=${confirmToken}`,
        }).catch(err => log.error({ err, email }, 'Subscribe confirmation email failed'));

        return res.status(200).json({ success: true });
    } catch (err) {
        log.error({ err, slug: req.params.slug }, 'Status subscribe error');
        return res.status(500).json({ error: 'Internal Server Error' });
    }
});

// GET /api/public/status/:slug/confirm?token=… — double opt-in completion
router.get('/status/:slug/confirm', rateLimiter('strict', 'status-confirm'), async (req, res) => {
    try {
        const { slug } = req.params;
        const { token } = req.query;
        if (!SLUG_RE.test(slug) || typeof token !== 'string' || token.length < 20) {
            return res.status(404).json({ error: 'NotFound' });
        }

        const { data: page } = await supabaseAdmin
            .from('status_pages')
            .select('id')
            .eq('slug', slug)
            .eq('published', true)
            .maybeSingle();
        if (!page) return res.status(404).json({ error: 'NotFound' });

        const { data: subscriber } = await supabaseAdmin
            .from('status_page_subscribers')
            .select('id')
            .eq('status_page_id', page.id)
            // The emailed token matches confirm_token_hash (migration 28) —
            // NOT unsubscribe_token: distinct credentials, distinct purposes.
            .eq('confirm_token_hash', hashToken(token))
            .maybeSingle();
        if (!subscriber) return res.status(404).json({ error: 'NotFound' });

        // One-time: confirming clears the confirm credential, so a replayed
        // link cannot re-activate an unsubscribed address.
        await supabaseAdmin
            .from('status_page_subscribers')
            .update({ confirmed_at: new Date().toISOString(), confirm_token_hash: null })
            .eq('id', subscriber.id);

        return res.status(200).json({ success: true });
    } catch (err) {
        log.error({ err, slug: req.params.slug }, 'Status confirm error');
        return res.status(500).json({ error: 'Internal Server Error' });
    }
});

// GET /api/public/status/:slug/unsubscribe?token=… — one-click opt-out
router.get('/status/:slug/unsubscribe', rateLimiter('strict', 'status-unsubscribe'), async (req, res) => {
    try {
        const { slug } = req.params;
        const { token, sid, sig } = req.query;

        // Two credential forms: the emailed unsubscribe token (legacy hash
        // lookup) or the stateless signed link from the email footers
        // (subscribeLinks.js — the raw token cannot be rebuilt from storage).
        const byToken = typeof token === 'string' && token.length >= 20;
        const byLink = typeof sid === 'string' && UUID_RE.test(sid) && typeof sig === 'string'
            && verifyUnsubscribe(sid, sig);
        if (!SLUG_RE.test(slug) || (!byToken && !byLink)) {
            return res.status(404).json({ error: 'NotFound' });
        }

        const { data: page } = await supabaseAdmin
            .from('status_pages')
            .select('id')
            .eq('slug', slug)
            .maybeSingle();
        if (!page) return res.status(404).json({ error: 'NotFound' });

        let update = supabaseAdmin
            .from('status_page_subscribers')
            .update({ unsubscribed_at: new Date().toISOString() })
            .eq('status_page_id', page.id);
        update = byToken
            ? update.eq('unsubscribe_token', hashToken(token))
            : update.eq('id', sid);

        await update;

        // Always 200 — no subscriber enumeration.
        return res.status(200).json({ success: true });
    } catch (err) {
        log.error({ err, slug: req.params.slug }, 'Status unsubscribe error');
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
            .select('id, slug, title, published, domain_ids, custom_domain, custom_domain_verified_at, custom_domain_token')
            .eq('workspace_id', req.workspace.id)
            .maybeSingle();

        // The editor needs the workspace's domains to pick from.
        const { data: domains } = await supabaseAdmin
            .from('domains')
            .select('id, url, is_active')
            .eq('workspace_id', req.workspace.id)
            .order('url');

        // Subscriber roster (masked): who opted in, who confirmed, who left.
        // The page id scopes the roster; pages without one have no subscribers.
        let subscribers = [];
        if (data?.id) {
            const { data: rows } = await supabaseAdmin
                .from('status_page_subscribers')
                .select('id, email, whatsapp_number, confirmed_at, unsubscribed_at, created_at')
                .eq('status_page_id', data.id)
                .order('created_at', { ascending: false })
                .limit(500);
            subscribers = (rows || []).map(r => ({
                id: r.id,
                email: maskEmail(r.email),
                whatsapp: maskNumber(r.whatsapp_number),
                confirmed: !!r.confirmed_at,
                unsubscribed: !!r.unsubscribed_at,
                subscribedAt: r.created_at,
            }));
        }

        return res.status(200).json({
            statusPage: data || null,
            domains: (domains || []).map(d => ({ id: d.id, url: d.url, isActive: d.is_active })),
            subscribers,
            subscriberCounts: {
                total: subscribers.filter(x => !x.unsubscribed).length,
                confirmed: subscribers.filter(x => x.confirmed && !x.unsubscribed).length,
                pending: subscribers.filter(x => !x.confirmed && !x.unsubscribed).length,
            },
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

        // Custom domain: the shape is validated here; ownership is proven by
        // the verify route. Verification state and the TXT token only reset
        // when the value actually CHANGES — the editor sends the field on
        // every save, and re-generating an unchanged domain's token would
        // silently de-verify it and break its DNS record.
        let customDomainReset = false;
        if (req.body?.custom_domain !== undefined) {
            const cd = typeof req.body.custom_domain === 'string'
                ? req.body.custom_domain.trim().toLowerCase().replace(/\.$/, '')
                : null;
            if (cd && !CUSTOM_DOMAIN_RE.test(cd)) {
                return res.status(400).json({
                    error: 'InvalidCustomDomain',
                    message: t('errors.statusPage.invalidCustomDomain', req.locale)
                });
            }
            const { data: existing } = await supabaseAdmin
                .from('status_pages')
                .select('custom_domain')
                .eq('workspace_id', req.workspace.id)
                .maybeSingle();

            if ((existing?.custom_domain || null) !== (cd || null)) {
                customDomainReset = true;
                patch.custom_domain = cd || null;
                patch.custom_domain_verified_at = null;
                patch.custom_domain_token = cd ? crypto.randomBytes(16).toString('hex') : null;
            }
        }

        const { data: page, error } = await supabaseAdmin
            .from('status_pages')
            .upsert({ workspace_id: req.workspace.id, ...patch }, { onConflict: 'workspace_id' })
            .select('slug, title, published, domain_ids, custom_domain, custom_domain_verified_at, custom_domain_token')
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

        // Surface the TXT token only when a custom domain was just set or
        // changed (verification needs it in DNS); the GET returns the
        // stored token otherwise.
        const token = customDomainReset ? (page.custom_domain_token || null) : undefined;

        return res.status(200).json({
            statusPage: page,
            ...(token ? { customDomainToken: token } : {})
        });
    } catch (err) {
        log.error({ err }, 'Status page save error');
        return res.status(500).json({
            error: 'StatusPageSaveFailed',
            message: t('errors.statusPage.saveFailed', req.locale)
        });
    }
});

// DELETE /status-page/subscribers/:id — remove one subscriber (owner/admin).
router.delete('/status-page/subscribers/:id', rateLimiter('standard', 'status-page'), requireRole('owner', 'admin'), async (req, res) => {
    try {
        if (!UUID_RE.test(req.params.id)) {
            return res.status(400).json({ error: 'NotFound' });
        }
        // Scoped by the workspace's page: a subscriber id from another
        // workspace matches nothing.
        const { data: page } = await supabaseAdmin
            .from('status_pages')
            .select('id')
            .eq('workspace_id', req.workspace.id)
            .maybeSingle();
        if (!page) return res.status(404).json({ error: 'NotFound' });

        const { error } = await supabaseAdmin
            .from('status_page_subscribers')
            .delete()
            .eq('id', req.params.id)
            .eq('status_page_id', page.id);
        if (error) throw error;

        return res.status(200).json({ success: true });
    } catch (err) {
        log.error({ err }, 'Subscriber delete failed');
        return res.status(500).json({ error: 'Internal Server Error' });
    }
});

// POST /status-page/subscribers/:id/resend — re-send the confirmation email
// to a stuck unconfirmed subscriber (the pre-migration-28 rows can never
// confirm on their own — their confirm hashes were never persisted).
router.post('/status-page/subscribers/:id/resend', rateLimiter('strict', 'status-page'), requireRole('owner', 'admin'), async (req, res) => {
    try {
        if (!UUID_RE.test(req.params.id)) {
            return res.status(400).json({ error: 'NotFound' });
        }
        const { data: page } = await supabaseAdmin
            .from('status_pages')
            .select('id, slug, title')
            .eq('workspace_id', req.workspace.id)
            .maybeSingle();
        if (!page) return res.status(404).json({ error: 'NotFound' });

        const { data: subscriber } = await supabaseAdmin
            .from('status_page_subscribers')
            .select('id, email, confirmed_at, unsubscribed_at')
            .eq('id', req.params.id)
            .eq('status_page_id', page.id)
            .maybeSingle();
        // Already confirmed or gone — nothing to resend; a silent success
        // keeps the endpoint from enumerating subscriber state.
        if (!subscriber || subscriber.confirmed_at || subscriber.unsubscribed_at) {
            return res.status(200).json({ success: true });
        }

        const confirmToken = crypto.randomBytes(24).toString('hex');
        await supabaseAdmin
            .from('status_page_subscribers')
            .update({ confirm_token_hash: hashToken(confirmToken) })
            .eq('id', subscriber.id);

        await sendConfirmationEmail({
            to: subscriber.email,
            slug: page.slug,
            title: pageTitle(page),
            confirmUrl: `${process.env.FRONTEND_URL || ''}/status/${page.slug}/confirm?token=${confirmToken}`,
        });

        return res.status(200).json({ success: true });
    } catch (err) {
        log.error({ err }, 'Subscriber resend failed');
        return res.status(500).json({ error: 'Internal Server Error' });
    }
});

// POST /api/status-page/custom-domain/verify — DNS ownership proof. The
// workspace proves it controls the custom hostname (CNAME at the app host or
// a _sentinel-verify TXT carrying the page token) before the domain is marked
// verified — which is also what the Caddy ask endpoint requires before it
// will let a certificate be issued for the hostname.
router.post('/status-page/custom-domain/verify', rateLimiter('standard', 'custom-domain-verify'), requireRole('owner', 'admin'), async (req, res) => {
    try {
        const { data: sp } = await supabaseAdmin
            .from('status_pages')
            .select('id, slug, custom_domain, custom_domain_token, custom_domain_verified_at')
            .eq('workspace_id', req.workspace.id)
            .maybeSingle();

        if (!sp?.custom_domain || !sp.custom_domain_token) {
            return res.status(400).json({
                error: 'NoCustomDomain',
                message: t('errors.statusPage.noCustomDomain', req.locale)
            });
        }

        const result = await verifyDomainOwnership({
            domain: sp.custom_domain,
            appHost: getAppHost(),
            token: sp.custom_domain_token,
        });

        if (!result.verified) {
            return res.status(400).json({
                error: 'NotVerified',
                message: t('errors.statusPage.notVerified', req.locale),
                method: null
            });
        }

        const now = new Date().toISOString();
        await supabaseAdmin
            .from('status_pages')
            .update({ custom_domain_verified_at: now })
            .eq('id', sp.id);

        log.info({ workspaceId: req.workspace.id, domain: sp.custom_domain, method: result.method },
            'Custom domain verified via DNS');

        return res.status(200).json({ verified: true, method: result.method, verifiedAt: now });
    } catch (err) {
        log.error({ err }, 'Custom domain verify error');
        return res.status(500).json({
            error: 'VerificationFailed',
            message: t('errors.statusPage.verifyFailed', req.locale)
        });
    }
});

module.exports = router;

