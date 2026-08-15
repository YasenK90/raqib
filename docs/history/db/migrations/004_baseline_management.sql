-- ============================================================================
-- Migration 004: Baseline Management
-- Adds screenshot URL and timestamp tracking for domain baselines
-- ============================================================================

BEGIN;

ALTER TABLE domains
  ADD COLUMN IF NOT EXISTS baseline_screenshot_url TEXT,
  ADD COLUMN IF NOT EXISTS baseline_set_at         TIMESTAMPTZ;

-- Backfill: domains that already have a hash were baselined at their last check
UPDATE domains
SET baseline_set_at = last_checked_at
WHERE baseline_hash IS NOT NULL AND baseline_set_at IS NULL;

COMMIT;
