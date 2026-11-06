import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import { renderWithProviders } from '../test/queryTestUtils';
import userEvent from '@testing-library/user-event';
import { LocaleProvider } from '../contexts/LocaleContext';
import { InviteDialog } from './Team';

// Invitations grant workspace access, so the payload contract is the feature:
// the email is trimmed, the role defaults to member, and an API error surfaces
// in the dialog instead of vanishing.

const create = vi.fn();
const onInvited = vi.fn();
const onClose = vi.fn();

vi.mock('../lib/api', () => ({
    getActiveWorkspaceId: () => 'ws_1',
    api: {
        invites: { create: (...a) => create(...a) },
    },
}));

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const renderDialog = (userRole = 'owner') =>
    renderWithProviders(
        <LocaleProvider>
            <InviteDialog
                open
                onClose={onClose}
                workspaceId="ws_1"
                userRole={userRole}
                onInvited={onInvited}
            />
        </LocaleProvider>
    );

beforeEach(() => {
    create.mockReset();
    onInvited.mockClear();
    onClose.mockClear();
    create.mockResolvedValue({ invitation: { invite_url: 'https://app.example/invite?token=abc' } });
});

describe('InviteDialog', () => {
    it('sends the trimmed email with the default member role', async () => {
        const user = userEvent.setup();
        renderDialog('owner');

        await user.type(screen.getByLabelText(/Email address/i), '  analyst@acme.example  ');
        await user.click(screen.getByRole('button', { name: /Create invite/i }));

        await waitFor(() => {
            expect(create).toHaveBeenCalledWith('ws_1', { email: 'analyst@acme.example', role: 'member' });
        });
    });

    it('shows the returned invite link after success', async () => {
        const user = userEvent.setup();
        renderDialog('owner');

        await user.type(screen.getByLabelText(/Email address/i), 'analyst@acme.example');
        await user.click(screen.getByRole('button', { name: /Create invite/i }));

        // The link renders as a read-only input value, not text content.
        await waitFor(() => {
            expect(screen.getByDisplayValue(/invite\?token=abc/)).toBeInTheDocument();
        });
        expect(onInvited).toHaveBeenCalled();
    });

    it('surfaces an API failure inside the dialog', async () => {
        const user = userEvent.setup();
        create.mockRejectedValueOnce(new Error('That person is already a member'));
        renderDialog('owner');

        await user.type(screen.getByLabelText(/Email address/i), 'analyst@acme.example');
        await user.click(screen.getByRole('button', { name: /Create invite/i }));

        await waitFor(() => {
            expect(screen.getByText('That person is already a member')).toBeInTheDocument();
        });
        expect(onInvited).not.toHaveBeenCalled();
        expect(create).toHaveBeenCalledTimes(1);
    });
});
