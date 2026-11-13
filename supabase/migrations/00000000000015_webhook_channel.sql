-- ============================================================================
-- 15: Generic webhook alert channel
-- ----------------------------------------------------------------------------
-- One more destination alongside email/WhatsApp/Slack/Telegram: the workspace
-- provides an HTTPS URL and every incident/recovery is POSTed to it as JSON.
-- This is the channel that unlocks Zapier/Make/n8n and every integration the
-- product will never build natively.
-- ============================================================================

ALTER TABLE public.workspaces
    ADD COLUMN IF NOT EXISTS webhook_url TEXT;
