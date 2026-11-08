-- ============================================================================
-- 31: Outbound webhook signing secret
-- ----------------------------------------------------------------------------
-- The outbound webhook channel POSTed an unsigned JSON envelope: a receiver
-- could not authenticate that an incident event came from Sentinel. (Better
-- Stack's outgoing webhooks are documented as unsigned; Sentry signs with an
-- HMAC over the raw body — Sentinel ships the Sentry-grade scheme plus a
-- timestamp window for replay protection.)
--
-- A per-workspace secret is generated when webhook_url is set and rotated
-- when the URL changes. Receivers verify:
--   expected = HMAC_SHA256(secret, "<t>.<rawBody>")
--   header   = "t=<unix-ts>,v1=<hex>"
-- with a constant-time compare and a 5-minute timestamp window.
-- ============================================================================

ALTER TABLE public.workspaces
    ADD COLUMN IF NOT EXISTS webhook_secret TEXT;
