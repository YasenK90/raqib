import React, { useState, useEffect, useCallback } from 'react';
import { useSearchParams, Link, useNavigate } from 'react-router-dom';
import { CheckCircle2, XCircle } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { api } from '../lib/api';
import { useLocale } from '../contexts/LocaleContext';
import { AuthShell } from '@/components/ui/auth-shell';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Kicker } from '@/components/ui/kicker';
import { Skeleton } from '@/components/ui/skeleton';

// EDITORIAL REGISTER — centered variant (CLAUDE.md v2.2 Phase 3).
// Logic preserved verbatim from AcceptInvite.jsx.legacy (api.invites.accept).

export function AcceptInvite() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { user, refreshProfile } = useAuth();
  const { t } = useLocale();

  const token = searchParams.get('token');

  const [status, setStatus] = useState('idle'); // idle | accepting | success | error
  const [message, setMessage] = useState('');

  const acceptInvite = useCallback(async () => {
    setStatus('accepting');
    setMessage('');
    try {
      const res = await api.invites.accept(token);
      setStatus('success');
      setMessage(res.message || t('auth.invite.joined'));
      // Refresh profile to pick up new membership
      await refreshProfile();
    } catch (err) {
      setStatus('error');
      setMessage(err.message || t('auth.invite.acceptFailed'));
    }
  }, [token, refreshProfile, t]);

  // If user is logged in and we have a token, accept automatically
  useEffect(() => {
    if (user && token && status === 'idle') {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- auto-accepting an invite on mount is the intended UX
      acceptInvite();
    }
  }, [user, token, status, acceptInvite]);

  // No token provided
  if (!token) {
    return (
      <AuthShell variant="centered">
        <Card>
          <CardContent className="space-y-4 p-6 text-center">
            <XCircle className="mx-auto h-10 w-10 text-destructive" aria-hidden="true" />
            <Kicker rule={false}>{t('auth.invite.invalid')}</Kicker>
            <h1 className="font-display text-2xl font-medium text-foreground">{t('auth.invite.invalidLink')}</h1>
            <p role="alert" className="text-sm text-muted-foreground">
              This invitation link is missing a token. Please ask the workspace owner for a new link.
            </p>
            <Link to="/login">
              <Button variant="secondary">{t('auth.goToLogin')}</Button>
            </Link>
          </CardContent>
        </Card>
      </AuthShell>
    );
  }

  // User not logged in — prompt to sign in
  if (!user) {
    return (
      <AuthShell variant="centered">
        <Card>
          <CardContent className="space-y-4 p-6 text-center">
            <Kicker rule={false}>{t('auth.invite.title')}</Kicker>
            <h1 className="font-display text-2xl font-medium text-foreground">
              {t('auth.invite.invited')}
            </h1>
            <p className="text-sm leading-relaxed text-muted-foreground">
              Someone invited you to join their workspace on Sentinel.
              Sign in or create an account to accept the invitation.
            </p>
            <div className="space-y-3 pt-2">
              <Link to={`/login?redirect=${encodeURIComponent(`/invite?token=${token}`)}`} className="block no-underline">
                <Button size="lg" className="w-full">
                  {t('auth.invite.signInToAccept')}
                </Button>
              </Link>
              <Link to={`/signup?redirect=${encodeURIComponent(`/invite?token=${token}`)}`} className="block no-underline">
                <Button variant="secondary" size="lg" className="w-full">
                  {t('auth.invite.createAnAccount')}
                </Button>
              </Link>
            </div>
            <p className="font-mono text-[0.6875rem] uppercase tracking-(--tracking-button) text-muted-foreground">
              {t('auth.invite.useInvitedEmail')}
            </p>
          </CardContent>
        </Card>
      </AuthShell>
    );
  }

  // Accepting state
  if (status === 'idle' || status === 'accepting') {
    return (
      <AuthShell variant="centered">
        <Card>
          <CardContent className="space-y-4 p-6 text-center" aria-busy="true">
            <Kicker rule={false}>{t('auth.invite.accepting')}</Kicker>
            <h1 className="font-display text-2xl font-medium text-foreground">{t('auth.invite.joining')}</h1>
            <div className="space-y-3 pt-2">
              <Skeleton className="h-4 w-3/4" />
              <Skeleton className="h-4 w-1/2" />
            </div>
          </CardContent>
        </Card>
      </AuthShell>
    );
  }

  // Success
  if (status === 'success') {
    return (
      <AuthShell variant="centered">
        <Card>
          <CardContent className="space-y-4 p-6 text-center">
            <CheckCircle2 className="mx-auto h-10 w-10 text-status-healthy" aria-hidden="true" />
            <Kicker rule={false}>{t('auth.invite.accepted')}</Kicker>
            <h1 className="font-display text-2xl font-medium text-foreground">{t('auth.invite.welcome')}</h1>
            <p className="text-sm text-muted-foreground">{message}</p>
            <Button size="lg" onClick={() => navigate('/dashboard')}>
              {t('auth.goToDashboard')}
            </Button>
          </CardContent>
        </Card>
      </AuthShell>
    );
  }

  // Error
  return (
    <AuthShell variant="centered">
      <Card>
        <CardContent className="space-y-4 p-6 text-center">
          <XCircle className="mx-auto h-10 w-10 text-destructive" aria-hidden="true" />
          <Kicker rule={false}>{t('common.failed')}</Kicker>
          <h1 className="font-display text-2xl font-medium text-foreground">{t('auth.invite.failed')}</h1>
          <p role="alert" className="text-sm text-muted-foreground">{message}</p>
          <div className="flex justify-center gap-3 pt-2">
            <Button variant="secondary" onClick={() => { setStatus('idle'); }}>
              {t('auth.invite.tryAgain')}
            </Button>
            <Link to="/dashboard">
              <Button>{t('auth.goToDashboard')}</Button>
            </Link>
          </div>
        </CardContent>
      </Card>
    </AuthShell>
  );
}
