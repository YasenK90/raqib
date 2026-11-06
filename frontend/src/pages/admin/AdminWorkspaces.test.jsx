import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import { renderWithProviders } from '../../test/queryTestUtils';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { LocaleProvider } from '../../contexts/LocaleContext';
import { AdminWorkspaces } from './AdminWorkspaces';

// The admin list is paginated server-side and its edit form feeds plan limits
// straight into a PATCH. Pinned: the page param actually moves, and an emptied
// max_domains field cannot send NaN — it clamps to 1.

const list = vi.fn();
const update = vi.fn();

vi.mock('../../lib/api', () => ({
    getActiveWorkspaceId: () => 'ws_1',
    api: {
        admin: {
            workspaces: {
                list: (...a) => list(...a),
                update: (...a) => update(...a),
            },
        },
    },
}));

vi.mock('../../contexts/AuthContext', () => ({
    useAuth: () => ({ isAdmin: true, user: null, profile: null, workspace: null, membership: { role: 'owner' } }),
}));

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const WORKSPACE = {
    id: 'ws_1',
    name: 'Acme',
    email: 'ops@acme.example',
    plan_tier: 'starter',
    max_domains: 10,
    domain_count: 4,
    subscription_status: 'active',
    created_at: '2026-10-27T10:00:00Z',
};

const renderPage = () =>
    renderWithProviders(
        <MemoryRouter>
            <LocaleProvider>
                <AdminWorkspaces />
            </LocaleProvider>
        </MemoryRouter>
    );

beforeEach(() => {
    list.mockResolvedValue({
        workspaces: [WORKSPACE],
        pagination: { page: 1, limit: 50, total: 60, totalPages: 2 },
    });
    update.mockResolvedValue({ success: true });
});

describe('AdminWorkspaces page', () => {
    it('renders workspaces with the pagination footer', async () => {
        renderPage();

        await screen.findByText('Acme');
        expect(list).toHaveBeenCalledWith({ page: 1 });
        expect(await screen.findByText(/Page 1 of 2/)).toBeInTheDocument();
    });

    it('requests page 2 when the footer next control is used', async () => {
        const user = userEvent.setup();
        renderPage();

        await screen.findByText(/Page 1 of 2/);
        // The footer's page buttons carry "Page {n}" aria-labels.
        await user.click(screen.getByRole('button', { name: 'Page 2' }));

        await waitFor(() => {
            expect(list).toHaveBeenCalledWith({ page: 2 });
        });
    });

    it('clamps an emptied max_domains to 1 instead of sending NaN', async () => {
        const user = userEvent.setup();
        renderPage();

        await screen.findByText('Acme');
        await user.click(screen.getByRole('button', { name: 'Edit' }));

        const input = screen.getByDisplayValue('10');
        await user.clear(input);
        await user.click(screen.getByRole('button', { name: 'Save' }));

        await waitFor(() => {
            expect(update).toHaveBeenCalledWith('ws_1', expect.objectContaining({ max_domains: 1 }));
        });
    });
});
