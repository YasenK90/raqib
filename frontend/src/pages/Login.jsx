import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';

export const Login = () => {
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [error, setError] = useState('');
    const [isLoading, setIsLoading] = useState(false);

    const { login } = useAuth();
    const navigate = useNavigate();

    const handleSubmit = async (e) => {
        e.preventDefault();
        setError('');
        setIsLoading(true);

        try {
            await login(email, password);
            navigate('/dashboard');
        } catch (err) {
            setError(err.message || 'Failed to sign in');
        } finally {
            setIsLoading(false);
        }
    };

    return (
        <div className="min-h-screen flex items-center justify-center p-4">
            <div className="w-full max-w-md glass-panel">
                <div className="text-center mb-8">
                    <div className="w-12 h-12 rounded-lg bg-accent-primary mx-auto mb-4 flex items-center justify-center shadow-[0_0_20px_rgba(124,58,237,0.4)]">
                        <svg className="w-6 h-6 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
                        </svg>
                    </div>
                    <h1 className="text-2xl font-bold mb-2">Welcome Back</h1>
                    <p className="text-text-muted">Sign in to manage your monitored domains</p>
                </div>

                {error && (
                    <div className="mb-6 p-4 rounded-md bg-danger/10 border border-danger/20 text-danger text-sm text-center">
                        {error}
                    </div>
                )}

                <form onSubmit={handleSubmit} className="flex-col gap-4">
                    <div className="form-group mb-4">
                        <label className="form-label">Email Address</label>
                        <input
                            type="email"
                            className="form-input w-full"
                            placeholder="you@agency.com"
                            value={email}
                            onChange={(e) => setEmail(e.target.value)}
                            required
                        />
                    </div>

                    <div className="form-group mb-6">
                        <div className="flex justify-between items-center mb-1">
                            <label className="form-label mb-0">Password</label>
                            <Link to="/forgot-password" className="text-xs text-accent-secondary hover:text-white">Forgot password?</Link>
                        </div>
                        <input
                            type="password"
                            className="form-input w-full"
                            placeholder="••••••••"
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            required
                        />
                    </div>

                    <button
                        type="submit"
                        className="btn btn-primary w-full justify-center py-2.5 text-base"
                        disabled={isLoading}
                    >
                        {isLoading ? 'Signing in...' : 'Sign In'}
                    </button>
                </form>

                <p className="mt-8 text-center text-sm text-text-muted">
                    Don't have an account? <Link to="/signup" className="text-accent-secondary font-medium hover:text-white">Sign up</Link>
                </p>
            </div>
        </div>
    );
};
