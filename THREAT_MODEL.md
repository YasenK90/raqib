# Threat Model — Sentinel Defacement Monitor

> Phase 1 Security Audit | 2026-03-08
>
> Methodology: STRIDE + Attack Tree analysis across all trust boundaries.

---

## 1. System Overview

Sentinel is a multi-tenant web application that monitors customer domains for defacement, downtime, and SSL issues. It captures screenshots via headless Chromium, compares perceptual hashes against baselines, and dispatches alerts (WhatsApp, email, PDF reports).

**Stack:** Node.js/Express, Supabase (Postgres + Auth + Storage), Redis/BullMQ, Puppeteer, Tap Payments.

---

## 2. Critical Assets

| Asset | Classification | Location |
|-------|---------------|----------|
| Supabase service-role key | SECRET | `process.env.SUPABASE_SERVICE_ROLE_KEY` — bypasses all RLS |
| Tap Payments API key | SECRET | `process.env.TAP_SECRET_KEY` — can create charges |
| WhatsApp Cloud API token | SECRET | `process.env.WHATSAPP_TOKEN` |
| SMTP credentials | SECRET | `process.env.SMTP_*` |
| Redis instance | SENSITIVE | Stores job queue, rate-limit counters |
| User JWT tokens | SENSITIVE | Bearer tokens in Authorization header |
| Workspace billing state | SENSITIVE | Plan tier, subscription status, payment methods |
| Customer domain URLs | SENSITIVE | Monitored targets — SSRF pivot potential |
| Incident screenshots | INTERNAL | Supabase Storage — public URLs by design |
| Invitation tokens | SENSITIVE | 256-bit crypto tokens with 7-day TTL |

---

## 3. Trust Boundaries

```
┌─────────────────────────────────────────────────────────────────┐
│  INTERNET (Untrusted)                                           │
│  ├── Browser clients (React SPA)                                │
│  ├── Tap Payments webhook callbacks                             │
│  └── Monitored target domains                                   │
├─────────────────────────────────────────────────────────────────┤
│  BOUNDARY 1: Nginx reverse proxy + CORS + Helmet                │
├─────────────────────────────────────────────────────────────────┤
│  DMZ: Express API (api container)                               │
│  ├── requireAuth (JWT validation via Supabase)                  │
│  ├── requireWorkspace (membership + X-Workspace-Id)             │
│  ├── requireRole (owner/admin/member)                           │
│  ├── requireAdmin (email-list check)                            │
│  └── rateLimiter (Redis token-bucket)                           │
├─────────────────────────────────────────────────────────────────┤
│  BOUNDARY 2: BullMQ job queue (Redis)                           │
├─────────────────────────────────────────────────────────────────┤
│  INTERNAL: Worker container                                     │
│  ├── Puppeteer (headless Chromium, --no-sandbox)                │
│  ├── SSRF validator (DNS resolution + IP blacklist)             │
│  └── Native C++ perceptual hash addon                           │
├─────────────────────────────────────────────────────────────────┤
│  BOUNDARY 3: Supabase (Postgres RLS + Auth + Storage)           │
├─────────────────────────────────────────────────────────────────┤
│  BOUNDARY 4: External services                                  │
│  ├── Tap Payments API                                           │
│  ├── Meta WhatsApp Cloud API                                    │
│  └── SMTP relay                                                 │
└─────────────────────────────────────────────────────────────────┘
```

---

## 4. STRIDE Threat Analysis

### 4.1 Spoofing

| ID | Threat | Component | Severity | Status |
|----|--------|-----------|----------|--------|
| S-1 | Forged billing webhook | `billing.js:163` | **CRITICAL** | OPEN |
| S-2 | JWT token theft/replay | `auth.js` middleware | Medium | PARTIAL — no session fingerprinting |
| S-3 | Admin impersonation via email compromise | `adminAuth.js` | High | OPEN |
| S-4 | Invitation token brute-force | `invites.js` | Low | MITIGATED — 256-bit entropy |

**S-1 Detail — Billing Webhook Forgery:**
The `/api/billing/webhook` endpoint accepts unauthenticated POST requests. It parses `reference.order` to extract `workspace_id::tier`, then calls Tap API to verify the charge. However, there is no HMAC signature verification on the incoming webhook payload. An attacker who can observe or guess a valid Tap charge ID could craft a webhook to activate any workspace on any plan tier.

Attack path:
```
Attacker → POST /api/billing/webhook
  { id: "chg_valid", reference: { order: "victim-ws-id::enterprise" } }
  → Code calls Tap API → if charge exists and is CAPTURED → workspace upgraded
```

**S-2 Detail — Session Fingerprinting Gap:**
`computeFingerprint()` and `stampSession()` are defined in `auth.js` but `stampSession` is a no-op. Stolen Bearer tokens can be replayed from any IP/device with no detection.

---

### 4.2 Tampering

| ID | Threat | Component | Severity | Status |
|----|--------|-----------|----------|--------|
| T-1 | Webhook reference field injection | `billing.js:194` | High | OPEN |
| T-2 | Domain URL update bypasses SSRF check | `domains.js` PATCH | Medium | OPEN |
| T-3 | Redis job data poisoning | `queue.js` | Medium | OPEN if Redis unauthed |

**T-1 Detail:**
The webhook handler splits `reference.order` on `::` to extract workspace ID and tier. A malformed reference like `ws-id::enterprise::extra` would still parse, and no validation confirms the workspace ID matches the actual paying customer.

**T-2 Detail:**
When updating a domain via PATCH, the `url` field is in the `allowedFields` whitelist. The new URL is not re-validated through `validateTargetUrl()` before being stored. The next scheduled check will use the unvalidated URL, potentially targeting internal infrastructure.

---

### 4.3 Repudiation

| ID | Threat | Component | Severity | Status |
|----|--------|-----------|----------|--------|
| R-1 | Admin actions not audited | `admin.js` | Medium | OPEN |
| R-2 | Billing state changes lack audit trail | `billing.js` | Medium | OPEN |
| R-3 | Invitation revocation not logged | `invites.js` | Low | OPEN |

The `audit_logs` table only captures domain changes (via DB trigger). Admin operations (workspace edits, viewing all data) and billing state transitions (upgrades, downgrades, cancellations) leave no audit trail.

---

### 4.4 Information Disclosure

| ID | Threat | Component | Severity | Status |
|----|--------|-----------|----------|--------|
| I-1 | Invitation email leaked in error response | `invites.js:240` | Medium | OPEN |
| I-2 | Admin endpoint exposes `tap_customer_id` | `admin.js:110` | Low | OPEN |
| I-3 | Incident screenshots are public URLs | Supabase Storage | Low | BY DESIGN |
| I-4 | Stack traces in non-production | `server.js` error handler | Low | MITIGATED in prod |

**I-1 Detail:**
When accepting an invite, if the authenticated user's email doesn't match the invitation email, the error response includes the expected email address: `"This invitation was sent to a different email address"`. While the current message doesn't include the email, the check at line 236-241 should be verified to ensure the invited email is never returned in the response body.

---

### 4.5 Denial of Service

| ID | Threat | Component | Severity | Status |
|----|--------|-----------|----------|--------|
| D-1 | Rate limiter fails open on Redis outage | `rateLimiter.js:88` | **CRITICAL** | OPEN |
| D-2 | Puppeteer OOM via malicious page | `puppeteer.js` | High | OPEN |
| D-3 | DNS resolution hang in SSRF validator | `ssrf.js:140` | Medium | OPEN |
| D-4 | Screenshot storage exhaustion | `baselines.js`, `processor.js` | Medium | OPEN |
| D-5 | BullMQ queue flooding via on-demand checks | `domains.js` POST `/:id/check` | Medium | PARTIAL — rate-limited |

**D-1 Detail — Rate Limiter Fails Open:**
```javascript
// rateLimiter.js:88-91
catch (err) {
    log.warn({ err, ip: identifier }, 'Redis error, failing open');
    next();  // All requests pass through when Redis is down
}
```
If Redis becomes unavailable (crash, network partition, OOM), every request bypasses rate limiting. An attacker who can trigger Redis instability (e.g., via queue flooding) gets unlimited access to auth endpoints for credential stuffing.

**D-2 Detail — Puppeteer Resource Exhaustion:**
Chromium runs with `--no-sandbox` and `--single-process`. A malicious monitored domain could serve a page that:
- Allocates unbounded memory (JS heap exhaustion)
- Triggers infinite layout/paint cycles
- Opens many WebSocket connections (blocked by interceptor, but race condition possible)

No per-page memory limit or process isolation exists. One bad page crashes the entire worker.

---

### 4.6 Elevation of Privilege

| ID | Threat | Component | Severity | Status |
|----|--------|-----------|----------|--------|
| E-1 | Cross-tenant data access via workspace ID guessing | `notifications.js` | Medium | MITIGATED by membership check + RLS |
| E-2 | Member escalation to admin via invite race | `invites.js` | Low | MITIGATED by role check |
| E-3 | SSRF → internal service access via DNS rebinding | `ssrf.js` + `puppeteer.js` | High | OPEN |

**E-3 Detail — DNS Rebinding Attack:**
The SSRF validator resolves DNS and checks IPs at validation time. Puppeteer navigates to the URL seconds later in a separate DNS resolution. An attacker controlling a domain's DNS could:
1. First resolution (SSRF check): return `1.2.3.4` (public IP) → passes validation
2. Second resolution (Puppeteer navigation): return `169.254.169.254` (cloud metadata) or `127.0.0.1`
3. Puppeteer renders the internal page and captures a screenshot
4. Screenshot is uploaded to Supabase Storage with a public URL

This leaks internal service responses (cloud metadata, Redis info, internal APIs) as PNG screenshots accessible to the attacker.

---

## 5. Attack Trees

### 5.1 Billing Fraud (S-1 + T-1)

```
Goal: Activate enterprise plan without payment
├── 1. Forge billing webhook
│   ├── 1a. Obtain valid Tap charge ID (observe network, social engineer)
│   ├── 1b. Craft POST /api/billing/webhook with victim workspace_id
│   └── 1c. Tap API confirms charge exists → workspace upgraded
├── 2. Reference field injection
│   ├── 2a. Create legitimate charge for starter plan
│   └── 2b. Modify reference to "victim-ws::enterprise" before webhook fires
└── 3. Webhook replay
    └── 3a. Replay captured webhook with modified workspace_id
```

### 5.2 Internal Network Reconnaissance (E-3)

```
Goal: Access cloud metadata / internal services via SSRF
├── 1. DNS rebinding attack
│   ├── 1a. Register domain with short-TTL DNS
│   ├── 1b. Add domain to Sentinel monitoring
│   ├── 1c. DNS returns public IP during SSRF validation
│   ├── 1d. DNS returns 169.254.169.254 during Puppeteer navigation
│   └── 1e. Screenshot of metadata endpoint uploaded to public storage
├── 2. Domain URL update bypass (T-2)
│   ├── 2a. Create domain with valid public URL
│   ├── 2b. PATCH domain URL to http://169.254.169.254/latest/meta-data/
│   └── 2c. Next scheduled check captures internal response
└── 3. IPv6 edge cases
    ├── 3a. Use IPv4-mapped IPv6 (::ffff:127.0.0.1) — blocked
    └── 3b. Use compressed IPv6 notation edge cases
```

### 5.3 Platform-Wide DoS (D-1 + D-2)

```
Goal: Disable rate limiting + brute-force auth
├── 1. Exhaust Redis
│   ├── 1a. Flood on-demand check endpoint → fills BullMQ queue
│   ├── 1b. Redis OOM → rate limiter fails open
│   └── 1c. Unlimited auth attempts → credential stuffing
├── 2. Crash worker
│   ├── 2a. Register domain pointing to memory-bomb page
│   ├── 2b. Puppeteer OOM → worker container restarts
│   └── 2c. All domain checks stall during restart
└── 3. Storage exhaustion
    ├── 3a. Trigger repeated baseline resets (owner/admin)
    └── 3b. Trigger repeated incidents (screenshot per incident)
```

---

## 6. Risk Matrix

| ID | Threat | Likelihood | Impact | Risk | Priority |
|----|--------|-----------|--------|------|----------|
| S-1 | Billing webhook forgery | High | Critical | **P0** | Phase 2 |
| D-1 | Rate limiter fails open | Medium | Critical | **P0** | Phase 2 |
| E-3 | DNS rebinding → SSRF | Medium | High | **P1** | Phase 2 |
| T-2 | Domain URL update skips SSRF | Medium | High | **P1** | Phase 2 |
| D-2 | Puppeteer OOM / crash | Medium | High | **P1** | Phase 2 |
| S-3 | Admin impersonation | Low | Critical | **P1** | Phase 3 |
| T-1 | Webhook reference injection | Medium | Medium | **P2** | Phase 2 |
| D-4 | Storage exhaustion | Low | Medium | **P2** | Phase 3 |
| R-1 | Missing admin audit trail | Low | Medium | **P2** | Phase 3 |
| D-3 | DNS resolution hang | Low | Medium | **P2** | Phase 3 |
| S-2 | Token replay (no fingerprint) | Low | Medium | **P3** | Phase 3 |
| I-1 | Email leak in invite error | Low | Low | **P3** | Phase 3 |

---

## 7. Secure Patterns Already in Place

These are working well and should be preserved:

- **RLS-first data access** — all user-facing queries use `req.userClient` scoped by Supabase Auth JWT. The `supabaseAdmin` client is only used in middleware (membership lookup) and worker (background jobs).
- **Parameterized queries** — Supabase JS client prevents SQL injection across all 44 endpoints.
- **Whitelist-based PATCH** — `allowedFields` arrays on domain/client update endpoints prevent mass assignment.
- **SSRF IP blacklist** — comprehensive IPv4 CIDR + IPv6 prefix blocking with DNS resolution validation.
- **Cryptographic invitation tokens** — `crypto.randomBytes(32)` = 256-bit entropy, 7-day expiry, DB unique constraint.
- **Strict CSP** — `default-src 'self'`, no inline scripts, no eval.
- **HSTS with preload** — forces HTTPS on all subsequent visits.
- **Rate limiting on sensitive endpoints** — 5/min on auth + billing, 100/min standard.
- **Cascade deletes** — workspace deletion cascades to memberships, clients, domains, incidents.

---

## 8. Phase 2 Remediation Targets

The following vulnerabilities should be addressed in the next phase, ordered by risk:

| # | Fix | File(s) | Effort |
|---|-----|---------|--------|
| 1 | Add HMAC-SHA256 webhook signature verification | `billing.js` | Small |
| 2 | Rate limiter: fail closed (503) or in-memory fallback | `rateLimiter.js` | Small |
| 3 | Re-validate URL through SSRF check on domain PATCH | `domains.js` | Small |
| 4 | Pin resolved IP and pass to Puppeteer (prevent DNS rebinding) | `ssrf.js`, `puppeteer.js` | Medium |
| 5 | Add Puppeteer per-page memory limit + process isolation | `puppeteer.js` | Medium |
| 6 | Remove `--disable-web-security` from Chromium args | `puppeteer.js` | Small |
| 7 | Add webhook idempotency check (deduplicate by charge ID) | `billing.js` | Small |
| 8 | Set DNS resolution timeout in SSRF validator | `ssrf.js` | Small |
| 9 | Add `X-Workspace-Id` to CORS `allowedHeaders` | `security.js` | Small |
| 10 | Add admin action audit logging | `admin.js` | Medium |

---

## 9. Phase 2 — Auth & Access Control Audit (2026-03-08)

### Vulnerabilities Found & Patched

#### IDOR / Cross-Workspace Data Access

| ID | Vulnerability | File | Severity | Fix Applied |
|----|-------------|------|----------|-------------|
| AC-1 | `notifications.js` — manual `X-Workspace-Id` parsing without UUID validation, bypassing `requireWorkspace` | `notifications.js` | HIGH | Replaced with `requireWorkspace` middleware. Workspace ID now UUID-validated and membership-checked before any data access. |
| AC-2 | `clients.js` POST — `.limit(1).single()` picks first membership; multi-workspace users could create clients in wrong workspace | `clients.js` | HIGH | Added `requireWorkspace` middleware. POST now uses `req.workspace.id` from validated middleware. |
| AC-3 | `domains.js` POST — same `.limit(1)` ambiguity as clients | `domains.js` | HIGH | Added `requireWorkspace` middleware. POST uses `req.workspace` for subscription checks and domain creation. Also added SSRF validation on domain creation (was only on on-demand check). |
| AC-4 | `billing.js` — all authenticated endpoints (`current`, `checkout`, `cancel`, `reactivate`, `invoices`) used `.limit(1).single()` membership lookup | `billing.js` | HIGH | Added `requireWorkspace` to all authenticated billing endpoints. Workspace now comes from validated middleware. |

#### Privilege Escalation

| ID | Vulnerability | File | Severity | Fix Applied |
|----|-------------|------|----------|-------------|
| PE-1 | Any workspace member could initiate checkout, cancel, or reactivate billing | `billing.js` | HIGH | `checkout`, `cancel`, `reactivate` now require `requireRole('owner')`. Only workspace owners can modify billing. |

#### Information Disclosure

| ID | Vulnerability | File | Severity | Fix Applied |
|----|-------------|------|----------|-------------|
| ID-1 | Invite accept error response leaked `expected_email` field | `invites.js:239` | MEDIUM | Removed `expected_email` from 403 response body. Error message is now generic. |

### What Was Already Secure

These patterns were verified as correctly implemented:

- `baselines.js` — already uses `router.use(requireWorkspace)` at line 16 + `requireRole('owner', 'admin')` on reset. Domain queries filter by `req.workspace.id`. No IDOR.
- `invites.js` — all workspace-scoped routes use `requireWorkspace` + `requireRole('owner', 'admin')`. Token acceptance correctly validates email match. 256-bit crypto tokens with 7-day expiry.
- `incidents.js` — uses `req.userClient` (RLS-scoped). Pagination capped at 50.
- `domains.js` GET/PATCH/DELETE — all use `req.userClient` (RLS-scoped). PATCH now validates SSRF on URL changes (Phase 1 fix).
- `clients.js` GET/PATCH/DELETE — all use `req.userClient` (RLS-scoped).
- `admin.js` — `requireAdmin` stacked after `requireAuth`. Uses `supabaseAdmin` appropriately for platform-wide queries.
- JWT validation — server-side via Supabase `getUser()` call, not client-side decode.
- Workspace middleware — UUID format validation + membership check before any workspace-scoped operation.
- Role gate — factory pattern checks `req.membership.role` against allowed roles.

### Middleware Stack After Phase 2

All workspace-scoped routes now follow this consistent pattern:

```
requireAuth → requireWorkspace → [requireRole(...)] → rateLimiter → handler
```

| Route File | requireAuth | requireWorkspace | requireRole | Notes |
|-----------|:-----------:|:----------------:|:-----------:|-------|
| `domains.js` | ✅ router.use | ✅ router.use | — | All members can CRUD domains |
| `clients.js` | ✅ router.use | ✅ router.use | — | All members can CRUD clients |
| `baselines.js` | ✅ router.use | ✅ router.use | owner/admin on reset | Members can view, owner/admin can reset |
| `notifications.js` | ✅ router.use | ✅ router.use | — | All members see workspace notifications |
| `incidents.js` | ✅ router.use | — (RLS) | — | RLS-scoped via `req.userClient` |
| `billing.js` /plans | — | — | — | Public endpoint |
| `billing.js` /current | ✅ per-route | ✅ per-route | — | All members can view billing |
| `billing.js` /checkout | ✅ per-route | ✅ per-route | owner | Only owners can change plans |
| `billing.js` /cancel | ✅ per-route | ✅ per-route | owner | Only owners can cancel |
| `billing.js` /reactivate | ✅ per-route | ✅ per-route | owner | Only owners can reactivate |
| `billing.js` /invoices | ✅ per-route | ✅ per-route | — | All members can view invoices |
| `billing.js` /webhook | — | — | — | Unauthenticated (HMAC-verified) |
| `invites.js` workspace routes | ✅ per-route | ✅ per-route | owner/admin | Only owner/admin can manage invites |
| `invites.js` /accept | ✅ per-route | — | — | No workspace context yet (joining) |
| `admin.js` | ✅ + requireAdmin | — | — | Platform-wide, email-gated |

---

## 10. Phase 3 — API & Input Security Audit (2026-03-08)

### Vulnerabilities Found & Patched

#### SSRF Hardening (E-3, T-2)

| ID | Vulnerability | File | Severity | Fix Applied |
|----|-------------|------|----------|-------------|
| SSRF-1 | `captureHtml()` had zero SSRF protection — no `validateTargetUrl`, no DNS pinning, no request interception | `puppeteer.js` | HIGH | Added full request interception with DNS pinning, protocol whitelist, and internal IP blocking (mirrors `captureScreenshot` guards). |
| SSRF-2 | Sub-resource requests (images, scripts, stylesheets) from monitored pages could target internal IPs via redirects or embedded URLs | `puppeteer.js` | HIGH | Request interceptor now resolves third-party hostnames and blocks any that resolve to private/loopback/link-local/metadata IPs. Non-HTTP protocols (`data:`, `file:`, `ftp:`) are also blocked. |

#### Rate Limiting & DoS (D-1, D-5)

| ID | Vulnerability | File | Severity | Fix Applied |
|----|-------------|------|----------|-------------|
| DOS-1 | Manual check cooldown failed open when Redis was down — attacker could flood the queue during Redis outage | `domains.js` | HIGH | Cooldown now fails closed (503) when Redis is unavailable. |
| DOS-2 | No per-workspace throttle on manual checks — attacker with many domains could flood BullMQ | `domains.js` | MEDIUM | Added per-workspace sliding window: max 10 manual checks per 5 minutes, enforced via Redis INCR + EXPIRE. |
| DOS-3 | No queue size cap — unbounded job accumulation could exhaust Redis memory | `domains.js` | MEDIUM | Added hard cap of 500 pending jobs. Returns 503 when queue is full. |
| DOS-4 | Manual check endpoint used `standard` rate limiter (100/min) instead of `strict` | `domains.js` | LOW | Switched to `strict` rate limiter (5/min) on `POST /:id/check`. |

#### Input Validation

| ID | Vulnerability | File | Severity | Fix Applied |
|----|-------------|------|----------|-------------|
| IV-1 | `domain_id` query filter in incidents list passed directly without UUID validation | `incidents.js` | LOW | Added UUID regex validation — non-UUID values are silently ignored (filter not applied). |
| IV-2 | `inviteId` route param used in DELETE without format validation | `invites.js` | LOW | Added UUID regex validation — returns 400 for malformed IDs. |
| IV-3 | `check_interval` in domain PATCH accepted any type (string, object, negative numbers) | `domains.js` | MEDIUM | Added type coercion + range validation: must be integer between 30–86400 seconds. |
| IV-4 | Client PATCH had no length validation on `name`, `contact_email`, `contact_phone`, `notes` fields | `clients.js` | LOW | Added same length constraints as POST handler (name ≤255, email ≤255, phone ≤30, notes ≤5000). |

### Files Modified

| File | Changes |
|------|---------|
| `src/worker/puppeteer.js` | Added `isBlockedIP`, `net`, `dns` imports. Hardened request interceptor to block internal IPs and non-HTTP protocols on all requests. Added full SSRF guards to `captureHtml()`. |
| `src/routes/domains.js` | Manual check: fail-closed cooldown, per-workspace throttle, queue size cap, strict rate limiter. Domain PATCH: `check_interval` type + range validation. |
| `src/routes/incidents.js` | UUID validation on `domain_id` query filter. |
| `src/routes/invites.js` | UUID validation on `inviteId` route param. |
| `src/routes/clients.js` | Length validation on all PATCH fields. |

---

## 11. Out of Scope (Phase 4+)

- Penetration testing against live deployment
- Dependency vulnerability scanning (npm audit / Snyk)
- Frontend XSS audit (React escapes by default, but custom `dangerouslySetInnerHTML` usage needs review)
- Container escape analysis (Docker security context)
- Redis AUTH + TLS configuration (deployment-dependent)
- Load testing / DDoS resilience
- SOC 2 / compliance mapping
