-- ============================================================================
-- 12: Slack and Telegram alert destinations
-- ----------------------------------------------------------------------------
-- Two new alert channels alongside email and WhatsApp. The pattern follows
-- whatsapp_number: the workspace carries its *destination*, credentials stay
-- env-global (TELEGRAM_BOT_TOKEN; Slack needs none — the incoming-webhook URL
-- is itself the credential and is per-workspace by design).
-- ============================================================================

ALTER TABLE public.workspaces
    ADD COLUMN IF NOT EXISTS slack_webhook_url TEXT,
    ADD COLUMN IF NOT EXISTS telegram_chat_id TEXT;
