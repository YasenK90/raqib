-- ============================================================================
-- Migration 006: Notification read tracking
-- Adds per-user read timestamp to memberships for notification feed
-- ============================================================================

ALTER TABLE memberships
    ADD COLUMN notification_read_at TIMESTAMPTZ;

-- Index for efficient unread-count queries
CREATE INDEX idx_memberships_notif_read
    ON memberships (user_id, workspace_id, notification_read_at);
