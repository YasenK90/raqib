-- ============================================================================
-- Content baseline for DOM-based defacement detection
-- ----------------------------------------------------------------------------
-- Detection had exactly one signal: a 64-bit perceptual hash of a 1280x720
-- screenshot, flagged at 40% variance. That misses two whole classes of
-- defacement:
--
--   * Small text changes — an injected line, a replaced headline, a swapped
--     contact number. Nowhere near 40% of the pixels.
--   * Invisible injections — a hidden iframe, an off-screen SEO link block, a
--     crypto-miner script, a conditional redirect. A screenshot cannot see these
--     at all; the page looks perfect.
--
-- `baseline_content` stores a versioned fingerprint of the post-JavaScript DOM:
-- normalized visible text and its hash, a tag-structure skeleton hash, script and
-- iframe hosts, form actions, canonical and robots directives, link counts, and
-- the final (post-redirect) URL. Comparison against it emits named signal codes
-- which a policy layer combines into a decision — the detector itself never
-- concludes "malicious".
--
-- JSONB rather than columns because the fingerprint is a single versioned
-- document read and written whole, never queried field-by-field. `version` inside
-- the document lets the comparator recognise a fingerprint it does not understand
-- and re-baseline instead of emitting garbage signals.
--
-- CRITICAL INVARIANT: `baseline_content` and `baseline_hash` must always describe
-- the same captured page state. If they drift, a check re-flags a change that was
-- just accepted. Every write goes through `approveCurrentState()` in
-- src/worker/baseline.js, which captures once and updates both.
-- ============================================================================

ALTER TABLE domains
    ADD COLUMN IF NOT EXISTS baseline_content    JSONB,
    ADD COLUMN IF NOT EXISTS baseline_content_at TIMESTAMPTZ;

COMMENT ON COLUMN domains.baseline_content IS
    'Versioned fingerprint of the post-JS DOM (see src/worker/content.js). Must describe the same capture as baseline_hash — write both via approveCurrentState().';
COMMENT ON COLUMN domains.baseline_content_at IS
    'When the content fingerprint was captured. Distinct from baseline_set_at so a content-only re-baseline is visible.';

-- Partial index: the scheduler and the checker both need "does this domain have a
-- content baseline yet", and the answer is skewed heavily toward yes once the
-- fleet has been checked once.
CREATE INDEX IF NOT EXISTS idx_domains_no_content_baseline
    ON domains (id) WHERE baseline_content IS NULL;
