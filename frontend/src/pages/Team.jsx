import React, { useState } from 'react';
import { Check, Clipboard, Mail, Plus, Users } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { api } from '../lib/api';
import { useQuery } from '@tanstack/react-query';
import { queryClient, qk, currentWs } from '../lib/queryClient';
import { useLocale } from '../contexts/LocaleContext';
import { formatDate } from '../lib/format';
import { PageHeader } from '@/components/ui/page-header';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Skeleton } from '@/components/ui/skeleton';
import { DossierRow } from '@/components/ui/dossier-grid';
import { toast } from 'sonner';

// DOSSIER REGISTER (CLAUDE.md v2.2 Phase 5). Logic preserved verbatim from
// Team.jsx.legacy (api.invites.list/create/revoke).

const ROLE_BADGE = {
  owner:  { variant: 'default',   key: 'team.role.owner' },
  admin:  { variant: 'warning',   key: 'team.role.admin' },
  member: { variant: 'secondary', key: 'team.role.member' },
};

/* ── Invite dialog ── */
// Named export: behavioural tests render the dialog directly.
export function InviteDialog({ open, onClose, workspaceId, userRole, onInvited }) {
  const { t } = useLocale();
  const [email, setEmail] = useState('');
  const [role, setRole] = useState('member');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [inviteUrl, setInviteUrl] = useState('');
  const [copied, setCopied] = useState(false);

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
      setError(err.message || t('team.createFailed'));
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
    <Dialog open={open} onOpenChange={(v) => !v && handleClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t('team.invite')}</DialogTitle>
          <DialogDescription>
            {t('team.inviteDialogDescription')}
          </DialogDescription>
        </DialogHeader>

        {inviteUrl ? (
          <div className="space-y-4">
            <Alert variant="success">
              <AlertTitle>{t('team.invitationCreated')}</AlertTitle>
              <AlertDescription>For {email}</AlertDescription>
            </Alert>
            <div className="space-y-2">
              <Label>{t('team.inviteLink')}</Label>
              <div className="flex gap-2">
                <Input readOnly value={inviteUrl} className="truncate" />
                <Button variant={copied ? 'default' : 'secondary'} onClick={handleCopy}>
                  {copied ? <Check aria-hidden="true" /> : <Clipboard aria-hidden="true" />}
                  {copied ? t('team.copied') : t('team.copy')}
                </Button>
              </div>
              <p className="text-sm text-muted-foreground">
                Share this link with {email}. It expires in 7 days.
              </p>
            </div>
            <DialogFooter>
              <Button variant="secondary" onClick={handleClose}>{t('common.done')}</Button>
            </DialogFooter>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="invite-email">{t('common.email')}</Label>
              <Input
                id="invite-email"
                type="email"
                className="font-sans"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder={t('team.placeholder.email')}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="invite-role">{t('team.role')}</Label>
              <Select value={role} onValueChange={setRole}>
                <SelectTrigger id="invite-role">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="member">Member — can view domains and incidents</SelectItem>
                  {userRole === 'owner' && (
                    <SelectItem value="admin">Admin — can manage domains, clients, and invites</SelectItem>
                  )}
                </SelectContent>
              </Select>
            </div>
            {error && (
              <Alert variant="destructive">
                <AlertTitle>{t('common.error')}</AlertTitle>
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            )}
            <DialogFooter>
              <Button variant="secondary" type="button" onClick={handleClose} disabled={loading}>
                {t('common.cancel')}
              </Button>
              <Button type="submit" disabled={loading}>
                <Mail aria-hidden="true" />
                {loading ? t('team.creating') : t('team.createInvite')}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

/* ── Team page ── */
export function Team() {
  const { workspace, membership } = useAuth();
  const { t, locale } = useLocale();

  const [revoking, setRevoking] = useState(null);
  const [revokeError, setRevokeError] = useState('');
  const [modalOpen, setModalOpen] = useState(false);

  const workspaceId = membership?.workspace_id || workspace?.id;
  const userRole = membership?.role || 'member';
  const canManage = userRole === 'owner' || userRole === 'admin';

  // Namespaced: the invite form above keeps its own loading/error state.
  // enabled replaces the fetcher's internal guard: with no workspace (or no
  // manage rights) the query simply never runs instead of resolving null.
  const ws = currentWs();
  const { data: invitesData, isPending, error: loadError, refetch: refetchInvitations } = useQuery({
    queryKey: qk.team(ws),
    queryFn: async () => {
      const res = await api.invites.list(workspaceId);
      return res.invitations || [];
    },
    enabled: Boolean(workspaceId && canManage),
  });
  const loading = isPending;
  const setInvitations = (updater) => queryClient.setQueryData(
    qk.team(ws),
    (prev) => (typeof updater === 'function' ? updater(prev) : updater)
  );
  const invitations = invitesData || [];

  const handleRevoke = async (inviteId) => {
    setRevoking(inviteId);
    try {
      await api.invites.revoke(workspaceId, inviteId);
      setInvitations(prev => (prev || []).filter(i => i.id !== inviteId));
      toast.success(t('team.revoked'));
    } catch (err) {
      setRevokeError(err.message || t('team.revokeFailed'));
    } finally {
      setRevoking(null);
    }
  };

  const pendingInvites = invitations.filter(i => !i.is_expired);
  const expiredInvites = invitations.filter(i => i.is_expired);

  if (loading) {
    return (
      <div className="mx-auto max-w-4xl space-y-6">
        <Skeleton className="h-6 w-48" />
        <Skeleton className="h-3.5 w-72" />
        <Skeleton className="h-[300px] w-full" />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader
        kicker={t('team.kicker')}
        title={t('team.title')}
        sub={t('team.subtitle')}
        action={
          canManage && (
            <Button onClick={() => setModalOpen(true)}>
              <Plus aria-hidden="true" />
              {t('team.inviteMember')}
            </Button>
          )
        }
      />

      {(loadError || revokeError) && (
        <Alert variant="destructive">
          <AlertTitle>{t('common.error')}</AlertTitle>
          <AlertDescription>{revokeError || t('team.loadFailed')}</AlertDescription>
        </Alert>
      )}

      {/* Current membership */}
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <Users className="h-4 w-4 text-primary" aria-hidden="true" />
            <CardTitle>{t('team.yourMembership')}</CardTitle>
          </div>
        </CardHeader>
        <CardContent>
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[2px] bg-muted font-mono text-sm font-semibold text-muted-foreground">
                {workspace?.name?.charAt(0)?.toUpperCase() || '?'}
              </div>
              <div>
                <p className="text-sm font-medium text-foreground">{workspace?.name || 'Workspace'}</p>
                <p className="font-mono text-[0.6875rem] uppercase tracking-(--tracking-button) text-muted-foreground">
                  {userRole}
                </p>
              </div>
            </div>
            <Badge variant={ROLE_BADGE[userRole]?.variant || 'secondary'}>
              {ROLE_BADGE[userRole] ? t(ROLE_BADGE[userRole].key) : userRole}
            </Badge>
          </div>
        </CardContent>
      </Card>

      {/* Pending invitations */}
      {canManage && (
        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <Mail className="h-4 w-4 text-primary" aria-hidden="true" />
              <CardTitle>
                {t('team.pendingInvitations')}
                {pendingInvites.length > 0 && (
                  <span className="ms-2 font-mono text-sm font-normal text-muted-foreground">
                    ({pendingInvites.length})
                  </span>
                )}
              </CardTitle>
            </div>
          </CardHeader>
          <CardContent className="p-0">
            {pendingInvites.length === 0 ? (
              <div className="px-6 py-8 text-center">
                <p className="font-mono text-[0.6875rem] uppercase tracking-(--tracking-badge) text-muted-foreground">
                  {t('team.noPendingInvitations')}
                </p>
                <p className="mt-1 text-sm text-muted-foreground">
                  {t('team.invitePrompt')}
                </p>
              </div>
            ) : (
              <div className="divide-y divide-border">
                {pendingInvites.map((invite) => (
                  <DossierRow key={invite.id} className="flex items-center justify-between px-6 py-3.5">
                    <div className="flex min-w-0 items-center gap-3">
                      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[2px] bg-primary/10 font-mono text-[0.6875rem] font-semibold text-primary">
                        {invite.email.charAt(0).toUpperCase()}
                      </div>
                      <div className="min-w-0">
                        <p className="truncate font-mono text-[0.8rem] font-medium text-foreground">
                          <span dir="ltr" className="inline-block text-start">{invite.email}</span>
                        </p>
                        <p className="font-mono text-[0.6875rem] text-muted-foreground">
                          Expires {formatDate(invite.expires_at, locale)}
                        </p>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-3">
                      <Badge variant={ROLE_BADGE[invite.role]?.variant || 'secondary'}>
                        {ROLE_BADGE[invite.role]?.label || invite.role}
                      </Badge>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => handleRevoke(invite.id)}
                        disabled={revoking === invite.id}
                        className="hover:text-destructive"
                      >
                        {revoking === invite.id ? t('team.revoking') : t('team.revoke')}
                      </Button>
                    </div>
                  </DossierRow>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Expired invitations */}
      {canManage && expiredInvites.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-muted-foreground">
              {t('team.expiredInvitations')}
              <span className="ms-2 font-mono text-sm font-normal">({expiredInvites.length})</span>
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <div className="divide-y divide-border">
              {expiredInvites.map((invite) => (
                <div key={invite.id} className="flex items-center justify-between px-6 py-3 opacity-60">
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[2px] bg-muted font-mono text-[0.6875rem] font-semibold text-muted-foreground">
                      {invite.email.charAt(0).toUpperCase()}
                    </div>
                    <div className="min-w-0">
                      <p dir="ltr" className="truncate text-start font-mono text-[0.8rem] text-muted-foreground">{invite.email}</p>
                      <p className="font-mono text-[0.6875rem] text-muted-foreground">
                        Expired {formatDate(invite.expires_at, locale)}
                      </p>
                    </div>
                  </div>
                  <Badge variant="pending">{t('team.expired')}</Badge>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Non-admin notice */}
      {!canManage && (
        <Card>
          <CardContent className="p-6 text-center">
            <p className="text-sm text-muted-foreground">
              {t('team.ownersOnly')}
            </p>
          </CardContent>
        </Card>
      )}

      <InviteDialog
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        workspaceId={workspaceId}
        userRole={userRole}
        onInvited={refetchInvitations}
      />
    </div>
  );
}
