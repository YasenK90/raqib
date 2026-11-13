import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { useLocale } from '../contexts/LocaleContext';
import { AuthShell } from '@/components/ui/auth-shell';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Kicker } from '@/components/ui/kicker';
import { Reveal } from '@/components/ui/reveal';

/* Google brand mark — third-party brand logo, the only sanctioned non-Lucide SVG */
const GoogleIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
    <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
    <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
    <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" />
    <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
  </svg>
);

// EDITORIAL REGISTER (CLAUDE.md v2.2 Phase 3): full BT6 hero treatment.
// Logic preserved verbatim from Signup.jsx.legacy.

export const Signup = () => {
  const [justSignedUp, setJustSignedUp] = useState(false);
  const [workspaceName, setWorkspaceName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  const { signup, loginWithGoogle } = useAuth();
  const { t } = useLocale();


  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    if (password.length < 8) {
      return setError(t('auth.passwordTooShort'));
    }
    setIsLoading(true);
    try {
      await signup(email, password, workspaceName);
      // Email verification is enforced: no session yet — show the notice
      // instead of navigating into an authenticated area.
      setJustSignedUp(true);
    } catch (err) {
      setError(err.message || t('auth.signupFailed'));
    } finally {
      setIsLoading(false);
    }
  };

  const handleGoogleLogin = async () => {
    setError('');
    setIsLoading(true);
    try {
      await loginWithGoogle();
    } catch (err) {
      setError(err.message || t('auth.googleFailed'));
      setIsLoading(false);
    }
  };

  if (justSignedUp) {
    return (
      <AuthShell
        kicker={t('auth.kicker.enlist')}
        title={t('auth.verifyEmail.title')}
        sub={t('auth.verifyEmail.body', { email })}
      >
        <div className="space-y-4">
          <Link to="/login" className="block">
            <Button size="lg" className="w-full">{t('auth.goToLogin')}</Button>
          </Link>
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      variant="split"
      kicker={t('auth.kicker.enlist')}
      headline={
        <>
          {t('auth.signupHero.headlineA')}
          <br />
          {t('auth.signupHero.headlineB')}
        </>
      }
      sub={t('auth.signupHero.sub')}
    >
      <Reveal className="space-y-6">
        <div className="space-y-2">
          <Kicker rule={false}>{t('auth.createAccount')}</Kicker>
          <h2 className="font-display text-3xl font-medium text-foreground">{t('auth.createYourAccount')}</h2>
          <p className="text-sm text-muted-foreground">{t('auth.signupSubtitle')}</p>
        </div>

        {error && (
          <Alert variant="destructive">
            <AlertTitle>{t('common.error')}</AlertTitle>
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="signup-workspace">{t('auth.workspaceName')}</Label>
            <Input
              id="signup-workspace"
              type="text"
              className="font-sans"
              placeholder={t('auth.placeholder.workspace')}
              value={workspaceName}
              onChange={(e) => setWorkspaceName(e.target.value)}
              required
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="signup-email">{t('auth.workEmail')}</Label>
            <Input
              id="signup-email"
              type="email"
              className="font-sans"
              placeholder={t('auth.placeholder.contactEmail')}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              autoComplete="email"
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="signup-password">{t('common.password')}</Label>
            <Input
              id="signup-password"
              type="password"
              placeholder="••••••••"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              minLength={8}
              autoComplete="new-password"
            />
            <p className="text-sm text-muted-foreground">{t('auth.passwordHint')}</p>
          </div>

          <Button
            id="signup-submit"
            type="submit"
            variant="magnetic"
            size="lg"
            className="w-full"
            disabled={isLoading}
          >
            {isLoading ? t('auth.signingUp') : t('auth.createAccount')}
          </Button>
        </form>

        <div className="flex items-center gap-4">
          <div className="h-px flex-1 bg-border" />
          <span className="font-mono text-[0.6875rem] uppercase tracking-(--tracking-header) text-muted-foreground">
            {t('auth.or')}
          </span>
          <div className="h-px flex-1 bg-border" />
        </div>

        <Button
          id="signup-google"
          type="button"
          variant="outline"
          size="lg"
          className="w-full normal-case tracking-normal"
          onClick={handleGoogleLogin}
          disabled={isLoading}
        >
          <GoogleIcon />
          {t('auth.continueWithGoogle')}
        </Button>

        <p className="text-center text-sm text-muted-foreground">
          {t('auth.haveAccount')}{' '}
          <Link to="/login" className="font-medium text-primary hover:text-foreground">
            {t('auth.signIn')}
          </Link>
        </p>
      </Reveal>
    </AuthShell>
  );
};
