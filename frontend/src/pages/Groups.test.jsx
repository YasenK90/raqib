import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import { renderWithProviders } from '../test/queryTestUtils';
import userEvent from '@testing-library/user-event';
import { LocaleProvider } from '../contexts/LocaleContext';
import { Groups } from './Groups';

// Groups organise domains; deleting one must NOT delete its domains. The
// payload contract (create sends the four fields; delete goes through a
// named-consequence confirm) and that guarantee are what is pinned.

const list = vi.fn();
const create = vi.fn();
const remove = vi.fn();

vi.mock('../lib/api', () => ({
    getActiveWorkspaceId: () => 'ws_1',
    api: {
        groups: {
            list: (...a) => list(...a),
            create: (...a) => create(...a),
            delete: (...a) => remove(...a),
        },
    },
}));

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const GROUP = {
    id: 'grp_1',
    name: 'Acme Corp',
    domain_count: 3,
    contact_email: 'ops@acme.example',
    contact_phone: '',
    notes: '',
};

const renderPage = () =>
    renderWithProviders(
        <LocaleProvider>
            <Groups />
        </LocaleProvider>
    );

beforeEach(() => {
    vi.clearAllMocks();
    list.mockResolvedValue({ groups: [GROUP] });
    create.mockResolvedValue({ success: true });
    remove.mockResolvedValue({ success: true });
});

describe('Groups page', () => {
    it('renders groups with their domain counts', async () => {
        renderPage();

        await screen.findByText('Acme Corp');
        expect(screen.getByText(/3/)).toBeInTheDocument();
    });

    it('creates a group with the form payload', async () => {
        const user = userEvent.setup();
        renderPage();

        await user.click(screen.getByRole('button', { name: /Add group/i }));
        await user.type(screen.getByLabelText(/Group name/i), 'Nova LLC');
        await user.click(screen.getByRole('button', { name: 'Save group' }));

        await waitFor(() => {
            expect(create).toHaveBeenCalledWith({
                name: 'Nova LLC',
                contact_email: '',
                contact_phone: '',
                notes: '',
            });
        });
    });

    it('deletes through a confirm that names the consequence', async () => {
        const user = userEvent.setup();
        renderPage();

        await screen.findByText('Acme Corp');
        await user.click(screen.getByRole('button', { name: /Delete group/i }));

        // Nothing deleted on the click alone; the dialog explains the outcome.
        expect(remove).not.toHaveBeenCalled();
        expect(screen.getByText('Delete this group?')).toBeInTheDocument();
        expect(screen.getByText(/Its domains stay monitored and become ungrouped\./)).toBeInTheDocument();

        await user.click(screen.getByRole('button', { name: /^Delete$/ }));
        await waitFor(() => {
            expect(remove).toHaveBeenCalledWith('grp_1');
        });
    });
});
