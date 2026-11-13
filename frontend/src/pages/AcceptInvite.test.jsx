import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { LocaleProvider } from '../contexts/LocaleContext';
import { AcceptInvite } from './AcceptInvite';

// The invite is an authorization grant arriving by link, so its states are
// the contract: no token explains itself, a signed-out visitor is routed to
// sign-in with the token preserved through the redirect, and the auto-accept
// path reports success and failure honestly.

const accept = vi.fn();
const refreshProfile = vi.fn();
const user = { current: null };

vi.mock('../lib/api', () => ({
    getActiveWorkspaceId: () => 'ws_1',
    api: {
        invites: { accept: (...a) => accept(...a) },
    },
}));

vi.mock('../contexts/AuthContext', () => ({
    useAuth: () => ({ user: user.current, refreshProfile: (...a) => refreshProfile(...a) }),
}));

const renderPage = (token) =>
    render(
        <MemoryRouter initialEntries={[token ? `/invite?token=${token}` : '/invite']}>
            <LocaleProvider>
                <AcceptInvite />
            </LocaleProvider>
        </MemoryRouter>
    );

beforeEach(() => {
    vi.clearAllMocks();
    user.current = { id: 'usr_1', email: 'analyst@acme.example' };
    accept.mockResolvedValue({ message: 'Welcome to Acme Corp.' });
    refreshProfile.mockResolvedValue({});
});

describe('AcceptInvite', () => {
    it('explains a link with no token instead of crashing', () => {
        renderPage(null);

        expect(screen.getByText(/missing a token/i)).toBeInTheDocument();
        expect(accept).not.toHaveBeenCalled();
    });

    it('routes a signed-out visitor to sign-in with the token preserved', () => {
        user.current = null;
        renderPage('tok_123');

        expect(screen.getByText(/Sign in or create an account/i)).toBeInTheDocument();
        const link = screen.getByRole('link', { name: /sign in to accept/i });
        expect(link.getAttribute('href')).toBe(`/login?redirect=${encodeURIComponent('/invite?token=tok_123')}`);
        expect(accept).not.toHaveBeenCalled();
    });

    it('auto-accepts for a signed-in user and shows the workspace message', async () => {
        renderPage('tok_123');

        await waitFor(() => {
            expect(accept).toHaveBeenCalledWith('tok_123');
        });
        await screen.findByText(/Welcome to Acme Corp\./);
        expect(refreshProfile).toHaveBeenCalled();
    });

    it('surfaces an API failure with a retry', async () => {
        accept.mockRejectedValueOnce(new Error('That invitation has expired.'));
        renderPage('tok_123');

        await screen.findByText('That invitation has expired.');
        expect(refreshProfile).not.toHaveBeenCalled();
        expect(screen.getByRole('button', { name: /try again/i })).toBeInTheDocument();
    });
});
