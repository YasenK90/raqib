import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../lib/api';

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
        <div className="auth-layout">
            <div className="auth-hero">
                <div className="hero-content">
                    <div className="hero-logo">
                        <svg style={{ width: '22px', height: '22px' }} fill="none" viewBox="0 0 24 24" stroke="white">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
                        </svg>
                    </div>
                    <h1>Reset your password</h1>
                    <p className="hero-subtitle">
                        Enter your account email and we’ll send you a link to set a new password.
                    </p>
                </div>
            </div>

            <div className="auth-form-side">
                <div className="auth-form-container">
                    <div className="logo-mark">
                        <svg style={{ width: '20px', height: '20px' }} fill="none" viewBox="0 0 24 24" stroke="white">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
                        </svg>
                    </div>
                    <h2 className="mb-2">Password Reset</h2>
                    <p className="text-secondary text-sm mb-6">We’ll email you a link to reset your password.</p>

                    {sent ? (
                        <div className="space-y-4">
                            <div className="alert alert-success">
                                If an account exists for <strong>{email}</strong>, you will receive a password reset link. Check your inbox and spam folder.
                            </div>
                            <Link to="/login" className="btn btn-primary w-full" style={{ padding: '0.625rem 1rem', fontSize: '0.875rem', textDecoration: 'none', textAlign: 'center', display: 'block' }}>
                                Back to Sign in
                            </Link>
                        </div>
                    ) : (
                        <form onSubmit={handleSubmit}>
                            {error && (
                                <div className="alert alert-danger mb-4">{error}</div>
                            )}
                            <div className="form-group mb-6">
                                <label className="form-label">Email address</label>
                                <input
                                    type="email"
                                    className="form-input"
                                    placeholder="you@agency.com"
                                    value={email}
                                    onChange={(e) => setEmail(e.target.value)}
                                    required
                                    autoComplete="email"
                                />
                            </div>
                            <button
                                type="submit"
                                className="btn btn-primary w-full"
                                style={{ padding: '0.625rem 1rem', fontSize: '0.875rem' }}
                                disabled={isLoading}
                            >
                                {isLoading ? 'Sending…' : 'Send reset link'}
                            </button>
                        </form>
                    )}

                    <div className="auth-footer mt-6">
                        <Link to="/login">Back to Sign in</Link>
                    </div>
                </div>
            </div>
        </div>
    );
};
