# Sentinel Public API

Read-only access to a workspace's monitoring data via workspace API keys.
The machine-readable spec lives at `GET /api/v1/openapi.json` (key-auth'd
like every v1 route).

## Authentication

Every v1 request carries a Bearer key created under Settings → API keys
(owner/admin). Keys are shown **once** at creation and stored only as a
SHA-256 hash — a leaked key cannot be recovered from the database, only
revoked.

```bash
curl -H "Authorization: Bearer sk_live_…" \
     -H "X-Workspace-Id: <workspace-uuid>" \
     https://app.yourdomain.com/api/v1/domains
```

The `X-Workspace-Id` header selects the workspace when an account belongs to
several. Keys belong to exactly one workspace; the subscription must be
`active` or `trialing` (403 `SubscriptionInactive` otherwise).

## Endpoints

| Endpoint | Purpose |
|---|---|
| `GET /api/v1/domains?page=&limit=` | Monitored domains with status, 30-day uptime, integrity score |
| `GET /api/v1/domains/:id` | One domain: uptime series (per-day), integrity score + version |
| `GET /api/v1/incidents?type=&severity=&status=&page=&limit=` | Incident history, newest first. `type` includes `vulnerable_stack` — the site's fingerprinted software matched a CISA known-exploited vulnerability (details carry the CVE id, matched component and version) |
| `GET /api/v1/openapi.json` | The OpenAPI 3.0.3 spec for this surface |

Pagination: `page` (1..10,000), `limit` (1..100, default 50) with
`{ page, limit, total }` metadata on list responses. Invalid filter values
are rejected, not silently ignored.

## Errors and rate limits

Errors are `{ "error": "<code>", "message": "<human text>" }` — `Unauthorized`
(401), `SubscriptionInactive` (403), `NotFound` (404), `Internal Server Error`
(500).

Every response carries rate-limit headers; exceeding them returns 429 with
`Retry-After`:

```
X-RateLimit-Limit: 100
X-RateLimit-Remaining: 42
X-RateLimit-Reset: 1760000000
```

Limits are per key (100 req/min) regardless of plan tier.

## Webhooks (outbound)

Alert channels include a webhook: one JSON POST per incident open/resolve to
the workspace's https URL, 10-second timeout, no retries (the incident row is
the durable record — re-delivery is a future scope).

Envelope (additive contract — new keys may appear, existing keys never
disappear):

```json
{
  "event": "opened",
  "occurred_at": "2026-11-08T10:00:00.000Z",
  "workspace": { "id": "…", "name": "Acme" },
  "domain": { "id": "…", "url": "https://acme.example/" },
  "incident": { "id": "…", "type": "defacement", "severity": "critical", "status": "open", "details": {} },
  "text": "Defacement detected on https://acme.example/ …"
}
```

**Verification.** Every delivery carries:

```
X-Sentinel-Signature: t=1760000000,v1=<64-hex>
```

where `v1 = HMAC_SHA256(webhook_secret, "<t>.<raw-body>")` over the exact raw
request body bytes. The secret is generated when the webhook URL is set,
rotated when it changes, and shown **once** (Settings → Alert destinations).
Verify with a constant-time compare and reject timestamps older than 5
minutes:

```js
const [t, v1] = req.headers['x-sentinel-signature'].match(/^t=(\d+),v1=([0-9a-f]{64})$/).slice(1);
const expected = crypto.createHmac('sha256', SECRET).update(`${t}.${rawBody}`).digest('hex');
const fresh = Math.abs(Math.floor(Date.now() / 1000) - Number(t)) <= 300;
if (fresh && crypto.timingSafeEqual(Buffer.from(expected, 'hex'), Buffer.from(v1, 'hex'))) {
  // authentic + fresh
}
```

Setting the URL without a secret configured yet? The secret is generated in
the same request — the response carries `webhook_secret_rotated` once.
