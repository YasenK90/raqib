import React, { useState, useEffect, useCallback } from 'react';
import { useSearchParams, Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { api } from '../lib/api';
import { Card, CardBody } from '../components/ui/Card';
import { Button } from '../components/ui/Button';

/* ── Icons ── */
const ShieldIcon = () => (
  <svg className="w-8 h-8 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
  </svg>
);

const CheckCircleIcon = () => (
  <svg className="w-12 h-12 text-success" fill="none" stroke="currentColor" viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
  </svg>
);

const XCircleIcon = () => (
  <svg className="w-12 h-12 text-danger" fill="none" stroke="currentColor" viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M10 14l2-2m0 0l2-2m-2 2l-2-2m2 2l2 2m7-2a9 9 0 11-18 0 9 9 0 0118 0z" />
  </svg>
);


/* ═══════════════════════════════════════════════════════
   ACCEPT INVITE PAGE
   ═══════════════════════════════════════════════════════ */

export function AcceptInvite() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { user, refreshProfile } = useAuth();

  const token = searchParams.get('token');

  const [status, setStatus] = useState('idle'); // idle | accepting | success | error
  const [message, setMessage] = useState('');

  const acceptInvite = useCallback(async () => {
    setStatus('accepting');
    setMessage('');
    try {
      const res = await api.invites.accept(token);
      setStatus('success');
      setMessage(res.message || 'You have joined the workspace.');
      // Refresh profile to pick up new membership
      await refreshProfile();
    } catch (err) {
      setStatus('error');
      setMessage(err.message || 'Failed to accept invitation.');
    }
  }, [token, refreshProfile]);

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
      <div className="min-h-screen bg-surface-base flex items-center justify-center p-4">
        <Card className="w-full max-w-md">
          <CardBody>
            <div className="text-center py-6 space-y-4">
              <XCircleIcon />
              <h1 className="font-display text-xl font-bold text-text-primary">Invalid Invite Link</h1>
              <p role="alert" className="text-[0.8125rem] text-text-secondary">
                This invitation link is missing a token. Please ask the workspace owner for a new link.
              </p>
              <Link to="/login">
                <Button variant="secondary" size="md">Go to Login</Button>
              </Link>
            </div>
          </CardBody>
        </Card>
      </div>
    );
  }

  // User not logged in — prompt to sign in
  if (!user) {
    return (
      <div className="min-h-screen bg-surface-base flex items-center justify-center p-4">
        <div className="w-full max-w-md space-y-6 animate-fade-in">
          {/* Brand */}
          <div className="flex justify-center">
            <div className="w-14 h-14 rounded-[var(--radius-md)] bg-brand-600
                            flex items-center justify-center">
              <ShieldIcon />
            </div>
          </div>

          <Card>
            <CardBody>
              <div className="text-center py-4 space-y-4">
                <h1 className="font-display text-xl font-bold text-text-primary">
                  You've Been Invited
                </h1>
                <p className="text-[0.8125rem] text-text-secondary leading-relaxed">
                  Someone invited you to join their workspace on Sentinel.
                  Sign in or create an account to accept the invitation.
                </p>

                <div className="space-y-3 pt-2">
                  <Link to={`/login?redirect=${encodeURIComponent(`/invite?token=${token}`)}`} className="block no-underline">
                    <Button variant="primary" size="lg" className="w-full">
                      Sign in to accept
                    </Button>
                  </Link>
                  <Link to={`/signup?redirect=${encodeURIComponent(`/invite?token=${token}`)}`} className="block no-underline">
                    <Button variant="secondary" size="lg" className="w-full">
                      Create an account
                    </Button>
                  </Link>
                </div>

                <p className="text-[0.6875rem] text-text-tertiary pt-2">
                  You must use the same email address the invitation was sent to.
                </p>
              </div>
            </CardBody>
          </Card>
        </div>
      </div>
    );
  }

  // Accepting state
  if (status === 'idle' || status === 'accepting') {
    return (
      <div className="min-h-screen bg-surface-base flex items-center justify-center p-4">
        <Card className="w-full max-w-md">
          <CardBody>
            <div className="text-center py-8 space-y-4">
              <svg className="animate-spin h-10 w-10 text-brand-400 mx-auto" viewBox="0 0 24 24" fill="none">
                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
              </svg>
              <p className="text-[0.8125rem] text-text-secondary">Accepting invitation...</p>
            </div>
          </CardBody>
        </Card>
      </div>
    );
  }

  // Success
  if (status === 'success') {
    return (
      <div className="min-h-screen bg-surface-base flex items-center justify-center p-4">
        <Card className="w-full max-w-md animate-scale-in">
          <CardBody>
            <div className="text-center py-6 space-y-4">
              <div className="flex justify-center animate-slide-up">
                <CheckCircleIcon />
              </div>
              <h1 className="font-display text-xl font-bold text-text-primary animate-slide-up stagger-1">Welcome to the team!</h1>
              <p className="text-[0.8125rem] text-text-secondary animate-slide-up stagger-2">{message}</p>
              <div className="animate-slide-up stagger-3">
                <Button variant="primary" size="lg" onClick={() => navigate('/dashboard')}>
                  Go to Dashboard
                </Button>
              </div>
            </div>
          </CardBody>
        </Card>
      </div>
    );
  }

  // Error
  return (
    <div className="min-h-screen bg-surface-base flex items-center justify-center p-4">
      <Card className="w-full max-w-md animate-scale-in">
        <CardBody>
          <div className="text-center py-6 space-y-4">
            <div className="flex justify-center">
              <XCircleIcon />
            </div>
            <h1 className="font-display text-xl font-bold text-text-primary">Invitation Failed</h1>
            <p role="alert" className="text-[0.8125rem] text-text-secondary">{message}</p>
            <div className="flex justify-center gap-3 pt-2">
              <Button variant="secondary" size="md" onClick={() => { setStatus('idle'); }}>
                Try Again
              </Button>
              <Link to="/dashboard">
                <Button variant="primary" size="md">Go to Dashboard</Button>
              </Link>
            </div>
          </div>
        </CardBody>
      </Card>
    </div>
  );
}
