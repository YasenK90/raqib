import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../lib/api';
import { useLocale } from '../contexts/LocaleContext';
import { AuthShell } from '@/components/ui/auth-shell';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Kicker } from '@/components/ui/kicker';
import { Reveal } from '@/components/ui/reveal';

// EDITORIAL REGISTER — centered variant (CLAUDE.md v2.2 Phase 3).
// Logic preserved verbatim from ForgotPassword.jsx.legacy (api.auth.forgotPassword).

export const ForgotPassword = () => {
  const { t } = useLocale();
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setIsLoading(true);
    try {
      await api.auth.forgotPassword(email);
      setSent(true);
    } catch (err) {
      setError(err.message || t('auth.sendResetFailed'));
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <AuthShell variant="centered">
      <Reveal className="space-y-6">
        <div className="space-y-2">
          <Kicker rule={false}>{t('auth.kicker.recovery')}</Kicker>
          <h2 className="font-display text-3xl font-medium text-foreground">{t('auth.forgotPassword')}</h2>
          <p className="text-sm text-muted-foreground">
            {t('auth.forgotPasswordSub')}
          </p>
        </div>

        {sent ? (
          <div className="space-y-4">
            <Alert variant="success">
              <AlertTitle>{t('auth.linkSent')}</AlertTitle>
              <AlertDescription>
                {t('auth.resetSentTo', { email: '\u2063' })
                  .split('\u2063')
                  .flatMap((part, i) =>
                    i === 0
                      ? [part]
                      : [
                          <strong
                            key="email"
                            dir="ltr"
                            className="mx-1 inline-block text-foreground"
                          >
                            {email}
                          </strong>,
                          part,
                        ]
                  )}
              </AlertDescription>
            </Alert>
            <Link to="/login" className="block no-underline">
              <Button size="lg" className="w-full">
                {t('auth.backToSignIn')}
              </Button>
            </Link>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            {error && (
              <Alert variant="destructive">
                <AlertTitle>{t('common.error')}</AlertTitle>
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            )}
            <div className="space-y-2">
              <Label htmlFor="forgot-email">{t('common.email')}</Label>
              <Input
                id="forgot-email"
                type="email"
                className="font-sans"
                placeholder={t('auth.placeholder.email')}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                autoComplete="email"
              />
            </div>
            <Button type="submit" size="lg" className="w-full" disabled={isLoading}>
              {isLoading ? t('auth.sending') : t('auth.sendResetLink')}
            </Button>
          </form>
        )}

        <p className="text-center text-sm text-muted-foreground">
          <Link to="/login" className="font-medium text-primary hover:text-foreground">
            {t('auth.backToSignIn')}
          </Link>
        </p>
      </Reveal>
    </AuthShell>
  );
};
