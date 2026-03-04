import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';

export const Signup = () => {
    const [agencyName, setAgencyName] = useState('');
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [error, setError] = useState('');
    const [isLoading, setIsLoading] = useState(false);

    const { signup } = useAuth();
    const navigate = useNavigate();

    const handleSubmit = async (e) => {
        e.preventDefault();
        setError('');

        if (password.length < 8) {
            return setError('Password must be at least 8 characters long.');
        }

        setIsLoading(true);

        try {
            await signup(email, password, agencyName);
            navigate('/dashboard');
        } catch (err) {
            setError(err.message || 'Failed to create account');
        } finally {
            setIsLoading(false);
        }
    };

    return (
        <div className="min-h-screen flex items-center justify-center p-4">
            <div className="w-full max-w-md glass-panel">
                <div className="text-center mb-8">
                    <div className="w-12 h-12 rounded-lg bg-accent-secondary mx-auto mb-4 flex items-center justify-center shadow-[0_0_20px_rgba(6,182,212,0.4)]">
                        <svg className="w-6 h-6 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4" />
                        </svg>
                    </div>
                    <h1 className="text-2xl font-bold mb-2">Create Agency Account</h1>
                    <p className="text-text-muted">Start monitoring domains for your clients</p>
                </div>

                {error && (
                    <div className="mb-6 p-4 rounded-md bg-danger/10 border border-danger/20 text-danger text-sm text-center">
                        {error}
                    </div>
                )}

                <form onSubmit={handleSubmit} className="flex-col gap-4">
                    <div className="form-group mb-4">
                        <label className="form-label">Agency Name</label>
                        <input
                            type="text"
                            className="form-input w-full"
                            placeholder="Acme Web Solutions"
                            value={agencyName}
                            onChange={(e) => setAgencyName(e.target.value)}
                            required
                        />
                    </div>

                    <div className="form-group mb-4">
                        <label className="form-label">Work Email</label>
                        <input
                            type="email"
                            className="form-input w-full"
                            placeholder="hello@acme.com"
                            value={email}
                            onChange={(e) => setEmail(e.target.value)}
                            required
                        />
                    </div>

                    <div className="form-group mb-6">
                        <label className="form-label">Password</label>
                        <input
                            type="password"
                            className="form-input w-full"
                            placeholder="••••••••"
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            required
                            minLength={8}
                        />
                        <p className="text-xs text-text-muted mt-1">Must be at least 8 characters</p>
                    </div>

                    <button
                        type="submit"
                        className="btn btn-primary w-full justify-center py-2.5 text-base !bg-accent-secondary hover:!bg-accent-secondary/80"
                        disabled={isLoading}
                    >
                        {isLoading ? 'Creating account...' : 'Create Account'}
                    </button>
                </form>

                <p className="mt-8 text-center text-sm text-text-muted">
                    Already have an account? <Link to="/login" className="text-accent-secondary font-medium hover:text-white">Sign in</Link>
                </p>
            </div>
        </div>
    );
};
