import React, { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { Button } from '../components/ui/Button';

/* ── Icons ── */
const BuildingIcon = ({ size = 20 }) => (
  <svg style={{ width: size, height: size }} fill="none" viewBox="0 0 24 24" stroke="white">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4" />
  </svg>
);

const GoogleIcon = () => (
  <svg style={{ width: 18, height: 18 }} viewBox="0 0 24 24">
    <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
    <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
    <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" />
    <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
  </svg>
);

export const Signup = () => {
  const [searchParams] = useSearchParams();
  const [agencyName, setAgencyName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  const { signup, loginWithGoogle } = useAuth();
  const navigate = useNavigate();

  const redirectTo = searchParams.get('redirect') || '/dashboard';

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    if (password.length < 8) {
      return setError('Password must be at least 8 characters long.');
    }
    setIsLoading(true);
    try {
      await signup(email, password, agencyName);
      navigate(redirectTo);
    } catch (err) {
      setError(err.message || 'Failed to create account');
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
      setError(err.message || 'Failed to sign in with Google');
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
            <BuildingIcon size={22} />
          </div>
          <h1 className="font-display text-4xl font-extrabold tracking-tight leading-[1.15] mb-4 animate-slide-up">
            Launch your agency's<br />
            <span className="bg-gradient-to-r from-brand-300 to-info bg-clip-text text-transparent">monitoring operation</span>
          </h1>
          <p className="text-text-secondary text-base leading-relaxed mb-10 animate-slide-up stagger-1">
            Most agencies discover defacements days after they happen. Be the one who catches them in minutes, not days.
          </p>
          <ul className="flex flex-col gap-4">
            {[
              { icon: 'M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z', text: 'Set up in under 2 minutes, no code required' },
              { icon: 'M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z', text: 'SSL certificate expiry tracking included' },
              { icon: 'M3 10h18M7 15h1m4 0h1m-7 4h12a3 3 0 003-3V8a3 3 0 00-3-3H6a3 3 0 00-3 3v8a3 3 0 003 3z', text: 'Transparent pricing, no hidden fees' },
            ].map(({ icon, text }, i) => (
              <li key={text} className={`flex items-center gap-3 text-text-secondary text-[0.9rem] animate-slide-in-left stagger-${i + 3}`}>
                <div className="w-8 h-8 rounded-[var(--radius-sm)] bg-brand-500/15 flex items-center justify-center text-brand-400 shrink-0">
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d={icon} />
                  </svg>
                </div>
                {text}
              </li>
            ))}
          </ul>
        </div>
      </div>

      {/* ── Form Panel ── */}
      <div className="flex-1 flex items-center justify-center p-6 min-h-screen">
        <div className="w-full max-w-[400px] animate-slide-up">
          <div className="w-10 h-10 rounded-[var(--radius-md)] bg-brand-600 flex items-center justify-center mx-auto mb-6">
            <BuildingIcon />
          </div>

          <h1 className="font-display text-2xl font-bold tracking-tight text-center mb-1">Create your account</h1>
          <p className="text-text-secondary text-sm text-center mb-8">Start monitoring domains for your clients</p>

          {error && (
            <div role="alert" className="flex items-center gap-2 px-3.5 py-2.5 rounded-[var(--radius-sm)] bg-danger-muted border border-danger/20 text-danger text-[0.8125rem] mb-4 animate-slide-down">
              <svg className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit}>
            <div className="flex flex-col gap-1.5 mb-4 animate-slide-up stagger-1">
              <label htmlFor="signup-agency" className="text-[0.8125rem] font-medium text-text-secondary">Workspace name</label>
              <input
                id="signup-agency"
                type="text"
                className="form-input"
                placeholder="Acme Web Solutions"
                value={agencyName}
                onChange={(e) => setAgencyName(e.target.value)}
                required
              />
            </div>

            <div className="flex flex-col gap-1.5 mb-4 animate-slide-up stagger-2">
              <label htmlFor="signup-email" className="text-[0.8125rem] font-medium text-text-secondary">Work email</label>
              <input
                id="signup-email"
                type="email"
                className="form-input"
                placeholder="hello@acme.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                autoComplete="email"
              />
            </div>

            <div className="flex flex-col gap-1.5 mb-6 animate-slide-up stagger-3">
              <label htmlFor="signup-password" className="text-[0.8125rem] font-medium text-text-secondary">Password</label>
              <input
                id="signup-password"
                type="password"
                className="form-input"
                placeholder="••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                minLength={8}
                autoComplete="new-password"
              />
              <p className="text-xs text-text-tertiary">Must be at least 8 characters</p>
            </div>

            <div className="animate-slide-up stagger-4">
              <Button id="signup-submit" type="submit" size="lg" className="w-full" loading={isLoading}>
                {isLoading ? 'Creating account...' : 'Create Account'}
              </Button>
            </div>
          </form>

          <div className="flex items-center gap-4 my-6">
            <div className="flex-1 h-px bg-border-default" />
            <span className="text-text-tertiary text-xs uppercase tracking-wider">or</span>
            <div className="flex-1 h-px bg-border-default" />
          </div>

          <button
            id="signup-google"
            type="button"
            onClick={handleGoogleLogin}
            disabled={isLoading}
            className="w-full flex items-center justify-center gap-3 px-4 py-2.5 bg-surface-1 border border-border-default rounded-[var(--radius-sm)] text-text-primary text-sm font-medium cursor-pointer transition-all duration-[var(--duration-fast)] hover:bg-surface-2 hover:border-border-hover disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <GoogleIcon />
            Continue with Google
          </button>

          <p className="text-center mt-6 text-[0.8125rem] text-text-tertiary">
            Already have an account?{' '}
            <Link to="/login" className="text-brand-400 font-medium hover:text-brand-300">Sign in</Link>
          </p>
        </div>
      </div>
    </div>
  );
};
