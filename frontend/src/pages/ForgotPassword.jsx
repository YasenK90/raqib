import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../lib/api';
import { Button } from '../components/ui/Button';

/* ── Shield icon ── */
const ShieldIcon = ({ size = 20 }) => (
  <svg style={{ width: size, height: size }} fill="none" viewBox="0 0 24 24" stroke="white">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
  </svg>
);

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
    <div className="flex min-h-screen">
      {/* ── Hero Panel ── */}
      <div className="hidden lg:flex flex-1 bg-[linear-gradient(135deg,#080a18_0%,#0f1029_50%,#0a0c1a_100%)] relative overflow-hidden p-12 flex-col justify-center">
        <div className="absolute inset-0 opacity-[0.04]"
             style={{
               backgroundImage: 'linear-gradient(rgba(99,102,241,0.3) 1px, transparent 1px), linear-gradient(90deg, rgba(99,102,241,0.3) 1px, transparent 1px)',
               backgroundSize: '60px 60px',
             }} />
        <div className="absolute -top-[20%] -right-[30%] w-[600px] h-[600px] rounded-full bg-[radial-gradient(circle,rgba(99,102,241,0.08),transparent_70%)]" />
        <div className="absolute -bottom-[10%] -left-[20%] w-[400px] h-[400px] rounded-full bg-[radial-gradient(circle,rgba(56,189,248,0.05),transparent_70%)]" />

        <div className="relative z-10 max-w-[460px]">
          <div className="w-11 h-11 rounded-[var(--radius-md)] bg-brand-600 flex items-center justify-center mb-8">
            <ShieldIcon size={22} />
          </div>
          <h1 className="font-display text-4xl font-extrabold tracking-tight leading-[1.15] mb-4 animate-slide-up">
            Reset your password
          </h1>
          <p className="text-text-secondary text-base leading-relaxed animate-slide-up stagger-1">
            Enter your account email and we'll send you a link to set a new password.
          </p>
        </div>
      </div>

      {/* ── Form Panel ── */}
      <div className="flex-1 flex items-center justify-center p-6 min-h-screen">
        <div className="w-full max-w-[400px] animate-slide-up">
          <div className="w-10 h-10 rounded-[var(--radius-md)] bg-brand-600 flex items-center justify-center mx-auto mb-6">
            <ShieldIcon />
          </div>

          <h1 className="font-display text-2xl font-bold tracking-tight text-center mb-1">Password Reset</h1>
          <p className="text-text-secondary text-sm text-center mb-8">We'll email you a link to reset your password.</p>

          {sent ? (
            <div className="space-y-4">
              <div role="alert" className="flex items-start gap-2 px-3.5 py-2.5 rounded-[var(--radius-sm)] bg-success-muted border border-success/20 text-success text-[0.8125rem] animate-slide-down">
                If an account exists for <strong className="mx-1">{email}</strong>, you will receive a password reset link. Check your inbox and spam folder.
              </div>
              <Link to="/login" className="no-underline block">
                <Button size="lg" className="w-full">Back to Sign in</Button>
              </Link>
            </div>
          ) : (
            <form onSubmit={handleSubmit}>
              {error && (
                <div role="alert" className="flex items-center gap-2 px-3.5 py-2.5 rounded-[var(--radius-sm)] bg-danger-muted border border-danger/20 text-danger text-[0.8125rem] mb-4 animate-slide-down">
                  {error}
                </div>
              )}
              <div className="flex flex-col gap-1.5 mb-6 animate-slide-up stagger-1">
                <label htmlFor="forgot-email" className="text-[0.8125rem] font-medium text-text-secondary">Email address</label>
                <input
                  id="forgot-email"
                  type="email"
                  className="form-input"
                  placeholder="you@agency.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  autoComplete="email"
                />
              </div>
              <Button type="submit" size="lg" className="w-full" loading={isLoading}>
                {isLoading ? 'Sending...' : 'Send reset link'}
              </Button>
            </form>
          )}

          <p className="text-center mt-6 text-[0.8125rem] text-text-tertiary">
            <Link to="/login" className="text-brand-400 font-medium hover:text-brand-300">Back to Sign in</Link>
          </p>
        </div>
      </div>
    </div>
  );
};
