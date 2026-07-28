import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../lib/api';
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
      setError(err.message || 'Failed to send reset link');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <AuthShell variant="centered">
      <Reveal className="space-y-6">
        <div className="space-y-2">
          <Kicker rule={false}>Recovery</Kicker>
          <h2 className="font-display text-3xl font-medium text-foreground">Reset your password</h2>
          <p className="text-sm text-muted-foreground">
            We'll email you a link to reset your password.
          </p>
        </div>

        {sent ? (
          <div className="space-y-4">
            <Alert variant="success">
              <AlertTitle>Link sent</AlertTitle>
              <AlertDescription>
                If an account exists for <strong className="mx-1 text-foreground">{email}</strong>,
                you will receive a password reset link. Check your inbox and spam folder.
              </AlertDescription>
            </Alert>
            <Link to="/login" className="block no-underline">
              <Button size="lg" className="w-full">
                Back to sign in
              </Button>
            </Link>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            {error && (
              <Alert variant="destructive">
                <AlertTitle>Error</AlertTitle>
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            )}
            <div className="space-y-2">
              <Label htmlFor="forgot-email">Email address</Label>
              <Input
                id="forgot-email"
                type="email"
                className="font-sans"
                placeholder="you@company.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                autoComplete="email"
              />
            </div>
            <Button type="submit" size="lg" className="w-full" disabled={isLoading}>
              {isLoading ? 'Sending…' : 'Send reset link'}
            </Button>
          </form>
        )}

        <p className="text-center text-sm text-muted-foreground">
          <Link to="/login" className="font-medium text-primary hover:text-foreground">
            Back to sign in
          </Link>
        </p>
      </Reveal>
    </AuthShell>
  );
};
