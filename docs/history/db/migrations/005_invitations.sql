-- ============================================================================
-- Migration 005: Workspace Invitations
-- Secure token-based invite flow for team members
-- ============================================================================

BEGIN;

CREATE TABLE invitations (
    id           UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    email        TEXT NOT NULL,
    role         TEXT NOT NULL DEFAULT 'member'
        CHECK (role IN ('admin', 'member')),
    token        TEXT NOT NULL UNIQUE,
    invited_by   UUID NOT NULL,              -- auth.users.id of the inviter
    expires_at   TIMESTAMPTZ NOT NULL,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    UNIQUE (workspace_id, email)             -- one active invite per email per workspace
);

CREATE INDEX idx_invitations_workspace ON invitations (workspace_id);
CREATE INDEX idx_invitations_token     ON invitations (token);
CREATE INDEX idx_invitations_expires   ON invitations (expires_at);

-- RLS: workspace admins/owners can see and manage invitations
ALTER TABLE invitations ENABLE ROW LEVEL SECURITY;

CREATE POLICY "invitations_select_admin" ON invitations
    FOR SELECT
    USING (workspace_id IN (
        SELECT workspace_id FROM memberships
        WHERE user_id = auth.uid() AND role IN ('owner', 'admin')
    ));

CREATE POLICY "invitations_insert_admin" ON invitations
    FOR INSERT
    WITH CHECK (workspace_id IN (
        SELECT workspace_id FROM memberships
        WHERE user_id = auth.uid() AND role IN ('owner', 'admin')
    ));

CREATE POLICY "invitations_delete_admin" ON invitations
    FOR DELETE
    USING (workspace_id IN (
        SELECT workspace_id FROM memberships
        WHERE user_id = auth.uid() AND role IN ('owner', 'admin')
    ));

COMMIT;
