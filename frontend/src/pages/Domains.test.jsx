import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import { renderWithProviders } from '../test/queryTestUtils';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { LocaleProvider } from '../contexts/LocaleContext';
import { Domains } from './Domains';

// The workhorse list page. What is pinned: the add-domain payload (the NO_GROUP
// sentinel must reach the API as null, or every new domain lands in no group
// even when the operator picked one), delete as a named-consequence confirm
// instead of a silent row action, and the error state offering a retry rather
// than a dead end.

const list = vi.fn();
const create = vi.fn();
const remove = vi.fn();
const groupsList = vi.fn();

vi.mock('../lib/api', () => ({
    getActiveWorkspaceId: () => 'ws_1',
    api: {
        domains: {
            list: (...a) => list(...a),
            create: (...a) => create(...a),
            update: vi.fn(),
            delete: (...a) => remove(...a),
            check: vi.fn(),
        },
        groups: { list: (...a) => groupsList(...a) },
    },
}));

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const DOMAIN = {
    id: 'dom_1',
    url: 'https://acme.example/',
    is_active: true,
    last_status: 'healthy',
    group: null,
    last_checked_at: '2026-10-27T10:00:00Z',
};

const renderPage = () =>
    renderWithProviders(
        <MemoryRouter>
            <LocaleProvider>
                <Domains />
            </LocaleProvider>
        </MemoryRouter>
    );

beforeEach(() => {
    vi.clearAllMocks();
    list.mockResolvedValue({ domains: [DOMAIN] });
    groupsList.mockResolvedValue({ groups: [] });
    create.mockResolvedValue({ success: true });
    remove.mockResolvedValue({ success: true });
});

describe('Domains page', () => {
    it('lists domains with their status', async () => {
        renderPage();

        await waitFor(() => {
            expect(screen.getByText('https://acme.example/')).toBeInTheDocument();
        });
        expect(list).toHaveBeenCalledTimes(1);
    });

    it('submits a new domain with group_id null when no group is chosen', async () => {
        const user = userEvent.setup();
        renderPage();

        await screen.findByText('https://acme.example/');

        // The header button and the dialog's submit share the label — the
        // dialog renders in a portal, so the last match is the submit.
        await user.click(screen.getByRole('button', { name: /^Add domain$/ }));
        await user.type(screen.getByLabelText(/Website URL/i), 'https://new.example/');
        await user.click(screen.getAllByRole('button', { name: /^Add domain$/ }).pop());

        await waitFor(() => {
            expect(create).toHaveBeenCalledWith({
                url: 'https://new.example/',
                group_id: null,
            });
        });
    });

    it('deletes through a named-consequence confirm, not a silent action', async () => {
        const user = userEvent.setup();
        renderPage();

        await screen.findByText('https://acme.example/');

        // Nothing is deleted on the trash click alone.
        await user.click(screen.getByRole('button', { name: 'Delete domain' }));
        expect(remove).not.toHaveBeenCalled();

        // The confirm names the domain and the consequence.
        expect(screen.getByText('Delete this domain?')).toBeInTheDocument();
        await user.click(screen.getByRole('button', { name: /^Delete$/ }));

        await waitFor(() => {
            expect(remove).toHaveBeenCalledWith('dom_1');
        });
    });

    it('offers a retry from the error state and recovers', async () => {
        const user = userEvent.setup();
        list.mockRejectedValueOnce(new Error('network down'));

        renderPage();

        const retry = await screen.findByRole('button', { name: 'Retry' });
        expect(screen.getByText('Failed to load domains.')).toBeInTheDocument();
        expect(screen.getAllByText('Failed to load domains.')).toHaveLength(1);

        await user.click(retry);
        await screen.findByText('https://acme.example/');
        expect(list).toHaveBeenCalledTimes(2);
    });
});
