import React, { useState, useEffect, useCallback } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { api } from '../lib/api';
import { Card, CardHeader, CardBody } from '../components/ui/Card';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';

/* ── Icons ── */
const UsersIcon = () => (
  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z" />
  </svg>
);

const MailIcon = () => (
  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
  </svg>
);

const ClipboardIcon = () => (
  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M8 5H6a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2v-1M8 5a2 2 0 002 2h2a2 2 0 002-2M8 5a2 2 0 012-2h2a2 2 0 012 2m0 0h2a2 2 0 012 2v3m2 4H10m0 0l3-3m-3 3l3 3" />
  </svg>
);

const CheckIcon = () => (
  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M5 13l4 4L19 7" />
  </svg>
);

const PlusIcon = () => (
  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 4v16m8-8H4" />
  </svg>
);

const ROLE_BADGE = {
  owner:  { variant: 'brand',   label: 'Owner' },
  admin:  { variant: 'warning', label: 'Admin' },
  member: { variant: 'neutral', label: 'Member' },
};


/* ═══════════════════════════════════════════════════════
   INVITE MODAL
   ═══════════════════════════════════════════════════════ */

function InviteModal({ open, onClose, workspaceId, userRole, onInvited }) {
  const [email, setEmail] = useState('');
  const [role, setRole] = useState('member');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [inviteUrl, setInviteUrl] = useState('');
  const [copied, setCopied] = useState(false);

  if (!open) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    setInviteUrl('');
    try {
      const res = await api.invites.create(workspaceId, { email: email.trim(), role });
      setInviteUrl(res.invitation.invite_url);
      onInvited();
    } catch (err) {
      setError(err.message || 'Failed to create invitation.');
    } finally {
      setLoading(false);
    }
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback for older browsers
      const textarea = document.createElement('textarea');
      textarea.value = inviteUrl;
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const handleClose = () => {
    setEmail('');
    setRole('member');
    setError('');
    setInviteUrl('');
    setCopied(false);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 animate-fade-in" onClick={handleClose}>
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" />
      <div
        className="relative bg-surface-0 border border-border-default rounded-[var(--radius-lg)]
                    w-full max-w-md shadow-elevated animate-scale-in"
        onClick={e => e.stopPropagation()}
      >
        <div className="px-6 py-5 border-b border-border-default">
          <h2 className="font-display text-lg font-semibold">Invite Team Member</h2>
          <p className="text-[0.8125rem] text-text-tertiary mt-1">
            Send an invitation link to add someone to your workspace.
          </p>
        </div>

        {inviteUrl ? (
          /* ── Success: show invite URL ── */
          <div className="px-6 py-5 space-y-4">
            <div className="flex items-center gap-2 text-success text-[0.8125rem] font-medium">
              <CheckIcon />
              Invitation created for {email}
            </div>

            <div>
              <label className="block text-[0.75rem] font-medium text-text-tertiary uppercase tracking-wider mb-1.5">
                Invite Link
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  readOnly
                  value={inviteUrl}
                  className="flex-1 px-3 py-2 bg-surface-1 border border-border-default rounded-[var(--radius-sm)]
                             text-[0.8125rem] text-text-secondary font-mono truncate
                             focus:outline-none"
                />
                <Button variant={copied ? 'primary' : 'secondary'} size="md" onClick={handleCopy}>
                  {copied ? <CheckIcon /> : <ClipboardIcon />}
                  {copied ? 'Copied' : 'Copy'}
                </Button>
              </div>
              <p className="text-[0.6875rem] text-text-tertiary mt-2">
                Share this link with {email}. It expires in 7 days.
              </p>
            </div>

            <div className="flex justify-end pt-2">
              <Button variant="secondary" size="md" onClick={handleClose}>Done</Button>
            </div>
          </div>
        ) : (
          /* ── Form ── */
          <form onSubmit={handleSubmit}>
            <div className="px-6 py-5 space-y-4">
              <div>
                <label className="block text-[0.75rem] font-medium text-text-tertiary uppercase tracking-wider mb-1.5">
                  Email Address
                </label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={e => setEmail(e.target.value)}
                  placeholder="colleague@example.com"
                  className="w-full px-3 py-2 bg-surface-1 border border-border-default rounded-[var(--radius-sm)]
                             text-[0.8125rem] text-text-primary placeholder:text-text-tertiary
                             focus:outline-none focus:border-brand-500/50 focus:ring-1 focus:ring-brand-500/20
                             transition-colors"
                />
              </div>

              <div>
                <label className="block text-[0.75rem] font-medium text-text-tertiary uppercase tracking-wider mb-1.5">
                  Role
                </label>
                <select
                  value={role}
                  onChange={e => setRole(e.target.value)}
                  className="w-full px-3 py-2 bg-surface-1 border border-border-default rounded-[var(--radius-sm)]
                             text-[0.8125rem] text-text-primary
                             focus:outline-none focus:border-brand-500/50 focus:ring-1 focus:ring-brand-500/20
                             transition-colors cursor-pointer"
                >
                  <option value="member">Member — can view domains and incidents</option>
                  {userRole === 'owner' && (
                    <option value="admin">Admin — can manage domains, clients, and invites</option>
                  )}
                </select>
              </div>

              {error && (
                <div className="px-3 py-2 rounded-[var(--radius-sm)] bg-danger-muted border border-danger/20 text-danger text-[0.8125rem]">
                  {error}
                </div>
              )}
            </div>

            <div className="px-6 py-4 border-t border-border-default flex justify-end gap-3">
              <Button variant="secondary" size="md" onClick={handleClose} disabled={loading} type="button">
                Cancel
              </Button>
              <Button variant="primary" size="md" loading={loading} type="submit">
                <MailIcon />
                Create Invite
              </Button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}


/* ═══════════════════════════════════════════════════════
   TEAM PAGE
   ═══════════════════════════════════════════════════════ */

export function Team() {
  const { agency, membership } = useAuth();

  const [invitations, setInvitations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [revoking, setRevoking] = useState(null);
  const [modalOpen, setModalOpen] = useState(false);

  const workspaceId = membership?.workspace_id || agency?.id;
  const userRole = membership?.role || 'member';
  const canManage = userRole === 'owner' || userRole === 'admin';

  const fetchInvitations = useCallback(async () => {
    if (!workspaceId || !canManage) {
      setLoading(false);
      return;
    }
    try {
      setError('');
      const res = await api.invites.list(workspaceId);
      setInvitations(res.invitations || []);
    } catch {
      setError('Failed to load invitations.');
    } finally {
      setLoading(false);
    }
  }, [workspaceId, canManage]);

  useEffect(() => { fetchInvitations(); }, [fetchInvitations]);

  const handleRevoke = async (inviteId) => {
    setRevoking(inviteId);
    try {
      await api.invites.revoke(workspaceId, inviteId);
      setInvitations(prev => prev.filter(i => i.id !== inviteId));
    } catch (err) {
      setError(err.message || 'Failed to revoke invitation.');
    } finally {
      setRevoking(null);
    }
  };

  const pendingInvites = invitations.filter(i => !i.is_expired);
  const expiredInvites = invitations.filter(i => i.is_expired);

  if (loading) {
    return (
      <div className="max-w-4xl mx-auto space-y-6 animate-fade-in">
        <div className="h-6 w-48 rounded-[var(--radius-sm)] bg-gradient-to-r from-surface-1 via-surface-2 to-surface-1 bg-[length:200%_100%] animate-[shimmer_1.5s_ease-in-out_infinite]" />
        <div className="h-3.5 w-72 mt-2 rounded-[var(--radius-sm)] bg-gradient-to-r from-surface-1 via-surface-2 to-surface-1 bg-[length:200%_100%] animate-[shimmer_1.5s_ease-in-out_infinite]" />
        <div className="rounded-[var(--radius-lg)] h-[300px] bg-gradient-to-r from-surface-1 via-surface-2 to-surface-1 bg-[length:200%_100%] animate-[shimmer_1.5s_ease-in-out_infinite]" />
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto space-y-6 animate-fade-in">
      {/* Page header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight">Team</h1>
          <p className="text-text-secondary text-sm mt-1">
            Manage your workspace members and invitations.
          </p>
        </div>
        {canManage && (
          <Button variant="primary" size="md" onClick={() => setModalOpen(true)}>
            <PlusIcon />
            Invite Member
          </Button>
        )}
      </div>

      {error && (
        <div className="px-4 py-2.5 rounded-[var(--radius-sm)] bg-danger-muted border border-danger/20 text-danger text-[0.8125rem]">
          {error}
        </div>
      )}

      {/* Current user info */}
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <UsersIcon />
            <h2 className="font-display text-base font-semibold">Your Membership</h2>
          </div>
        </CardHeader>
        <CardBody>
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-full bg-surface-3 flex items-center justify-center
                              text-sm font-semibold text-text-secondary shrink-0">
                {agency?.name?.charAt(0)?.toUpperCase() || '?'}
              </div>
              <div>
                <p className="text-[0.8125rem] font-medium text-text-primary">{agency?.name || 'Workspace'}</p>
                <p className="text-[0.75rem] text-text-tertiary capitalize">{userRole}</p>
              </div>
            </div>
            <Badge variant={ROLE_BADGE[userRole]?.variant || 'neutral'} dot>
              {ROLE_BADGE[userRole]?.label || userRole}
            </Badge>
          </div>
        </CardBody>
      </Card>

      {/* Pending Invitations */}
      {canManage && (
        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <MailIcon />
              <h2 className="font-display text-base font-semibold">
                Pending Invitations
                {pendingInvites.length > 0 && (
                  <span className="ml-2 text-text-tertiary font-normal text-sm">({pendingInvites.length})</span>
                )}
              </h2>
            </div>
          </CardHeader>
          <CardBody className="!p-0">
            {pendingInvites.length === 0 ? (
              <div className="px-5 py-8 text-center">
                <p className="text-text-tertiary text-[0.8125rem]">No pending invitations.</p>
                <p className="text-text-tertiary text-[0.75rem] mt-1">
                  Invite team members to collaborate on your workspace.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-border-default">
                {pendingInvites.map(invite => (
                  <div key={invite.id} className="flex items-center justify-between px-5 py-3.5 hover:bg-surface-1 transition-colors">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-8 h-8 rounded-full bg-brand-500/15 flex items-center justify-center
                                      text-xs font-semibold text-brand-400 shrink-0">
                        {invite.email.charAt(0).toUpperCase()}
                      </div>
                      <div className="min-w-0">
                        <p className="text-[0.8125rem] font-medium text-text-primary truncate">{invite.email}</p>
                        <p className="text-[0.6875rem] text-text-tertiary">
                          Expires {new Date(invite.expires_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <Badge variant={ROLE_BADGE[invite.role]?.variant || 'neutral'}>
                        {ROLE_BADGE[invite.role]?.label || invite.role}
                      </Badge>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => handleRevoke(invite.id)}
                        loading={revoking === invite.id}
                        className="!text-text-tertiary hover:!text-danger"
                      >
                        Revoke
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardBody>
        </Card>
      )}

      {/* Expired Invitations */}
      {canManage && expiredInvites.length > 0 && (
        <Card>
          <CardHeader>
            <h2 className="font-display text-base font-semibold text-text-tertiary">
              Expired Invitations
              <span className="ml-2 font-normal text-sm">({expiredInvites.length})</span>
            </h2>
          </CardHeader>
          <CardBody className="!p-0">
            <div className="divide-y divide-border-default">
              {expiredInvites.map(invite => (
                <div key={invite.id} className="flex items-center justify-between px-5 py-3 opacity-60">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-8 h-8 rounded-full bg-surface-3 flex items-center justify-center
                                    text-xs font-semibold text-text-tertiary shrink-0">
                      {invite.email.charAt(0).toUpperCase()}
                    </div>
                    <div className="min-w-0">
                      <p className="text-[0.8125rem] text-text-secondary truncate">{invite.email}</p>
                      <p className="text-[0.6875rem] text-text-tertiary">
                        Expired {new Date(invite.expires_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
                      </p>
                    </div>
                  </div>
                  <Badge variant="neutral">Expired</Badge>
                </div>
              ))}
            </div>
          </CardBody>
        </Card>
      )}

      {/* Non-admin message */}
      {!canManage && (
        <Card>
          <CardBody>
            <p className="text-[0.8125rem] text-text-tertiary text-center py-4">
              Only workspace owners and admins can manage team invitations.
            </p>
          </CardBody>
        </Card>
      )}

      {/* Invite modal */}
      <InviteModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        workspaceId={workspaceId}
        userRole={userRole}
        onInvited={fetchInvitations}
      />
    </div>
  );
}
