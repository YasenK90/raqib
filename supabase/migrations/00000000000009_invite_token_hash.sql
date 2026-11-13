-- ============================================================================
-- 09: Invite tokens at rest
-- ----------------------------------------------------------------------------
-- Invitation links carry a 64-char token that grants workspace membership.
-- It was stored in plaintext, so anyone with read access to the table (a
-- support query, a leaked dump, log exposure) holds every live invitation.
-- Store sha256(token) instead: the raw token exists only in the invite URL,
-- lookups hash the presented value and hit a unique index, and the timing
-- question disappears with it — there is no token comparison in app code.
-- ============================================================================

ALTER TABLE public.invitations
    ADD COLUMN IF NOT EXISTS token_hash TEXT;

-- Backfill existing rows. sha256(bytea) is built in since PG 11.
UPDATE public.invitations
    SET token_hash = encode(sha256(convert_to(token, 'UTF8')), 'hex')
    WHERE token IS NOT NULL AND token_hash IS NULL;

-- token_hash is unique; the old column goes away entirely.
CREATE UNIQUE INDEX IF NOT EXISTS idx_invitations_token_hash
    ON public.invitations (token_hash);

ALTER TABLE public.invitations
    DROP COLUMN IF EXISTS token;
