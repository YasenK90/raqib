import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, waitFor, fireEvent } from '@testing-library/react';
import { renderWithProviders } from '../test/queryTestUtils';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { LocaleProvider } from '../contexts/LocaleContext';
import { Maintenance } from './Maintenance';
import en from '../i18n/catalogs/en';

// A window is the one control that can make the product deliberately silent
// during a critical incident. The role gate therefore matters as much as the form
// working, and the payload shape matters because sending the wrong recurrence
// fields produces a window that looks configured and never matches.

const list = vi.fn();
const create = vi.fn();
const remove = vi.fn();
const domainsList = vi.fn();
const role = { current: 'owner' };

vi.mock('../lib/api', () => ({
    getActiveWorkspaceId: () => 'ws_1',
    api: {
        maintenance: {
            list: (...a) => list(...a),
            create: (...a) => create(...a),
            update: vi.fn(),
            remove: (...a) => remove(...a),
        },
        domains: { list: (...a) => domainsList(...a) },
        auth: { updateProfile: vi.fn() },
    },
}));

vi.mock('../contexts/AuthContext', () => ({
    useAuth: () => ({ membership: { role: role.current }, user: null, profile: null, workspace: null }),
}));

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const renderPage = () =>
    renderWithProviders(
        <MemoryRouter>
            <LocaleProvider>
                <Maintenance />
            </LocaleProvider>
        </MemoryRouter>
    );

const ONCE_WINDOW = {
    id: 'mw_1',
    domain_id: null,
    recurrence: 'once',
    starts_at: '2026-08-20T18:00:00.000Z',
    ends_at: '2026-08-20T22:00:00.000Z',
    timezone: 'Asia/Dubai',
    reason: 'Platform upgrade',
    is_active: true,
};

const WEEKLY_WINDOW = {
    id: 'mw_2',
    domain_id: null,
    recurrence: 'weekly',
    start_time: '02:00:00',
    end_time: '04:00:00',
    days_of_week: [1, 3],
    timezone: 'Asia/Dubai',
    reason: null,
    is_active: true,
};

describe('Maintenance page', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        role.current = 'owner';
        list.mockResolvedValue({ windows: [] });
        domainsList.mockResolvedValue({ domains: [] });
        create.mockResolvedValue({ window: ONCE_WINDOW });
        remove.mockResolvedValue({});
    });

    it('offers scheduling to an owner', async () => {
        renderPage();
        await waitFor(() => expect(list).toHaveBeenCalled());
        expect(screen.getAllByText(en['maintenance.add']).length).toBeGreaterThan(0);
    });

    it('offers no scheduling control to a member', async () => {
        role.current = 'member';
        renderPage();

        await waitFor(() => expect(list).toHaveBeenCalled());
        expect(screen.queryByText(en['maintenance.add'])).toBeNull();
    });

    it('describes a one-off window as a span and a weekly one by its weekdays', async () => {
        list.mockResolvedValue({ windows: [ONCE_WINDOW, WEEKLY_WINDOW] });
        renderPage();

        await waitFor(() => expect(screen.getByText('Platform upgrade')).toBeInTheDocument());
        expect(screen.getByText(/Mon Wed · 02:00–04:00 Asia\/Dubai/)).toBeInTheDocument();
        expect(screen.getAllByText(en['maintenance.scope.workspace']).length).toBeGreaterThan(0);
    });

    // Mounts the page, opens a dialog and drives a form: several seconds under
    // full-suite CPU contention, well under a second alone. Local timeout rather
    // than a raised global default, which would mask slowness in other files.
    it('sends only the fields the chosen recurrence uses', async () => {
        const user = userEvent.setup({ delay: null, pointerEventsCheck: 0 });
        renderPage();
        await waitFor(() => expect(list).toHaveBeenCalled());

        await user.click(screen.getAllByText(en['maintenance.add'])[0]);

        // Default recurrence is `once`, so fill the span and submit.
        const starts = await screen.findByLabelText(en['maintenance.starts']);
        const ends = screen.getByLabelText(en['maintenance.ends']);
        fireEvent.change(starts, { target: { value: '2026-08-20T18:00' } });
        fireEvent.change(ends, { target: { value: '2026-08-20T22:00' } });
        await user.click(screen.getByText(en['common.save']));

        await waitFor(() => expect(create).toHaveBeenCalled());
        const payload = create.mock.calls[0][0];
        expect(payload.recurrence).toBe('once');
        expect(payload.starts_at).toEqual(expect.any(String));
        expect(payload.ends_at).toEqual(expect.any(String));
        // Recurring fields must be absent, not null-but-present, or the window
        // would describe two shapes at once.
        expect(payload.start_time).toBeUndefined();
        expect(payload.days_of_week).toBeUndefined();
        expect(payload.domain_id).toBeNull();
    }, 15000);

    it('surfaces the API validation message rather than a generic failure', async () => {
        const user = userEvent.setup({ delay: null, pointerEventsCheck: 0 });
        create.mockRejectedValue(new Error('ends_at must be after starts_at'));
        renderPage();
        await waitFor(() => expect(list).toHaveBeenCalled());

        await user.click(screen.getAllByText(en['maintenance.add'])[0]);
        fireEvent.change(await screen.findByLabelText(en['maintenance.starts']),
            { target: { value: '2026-08-20T22:00' } });
        fireEvent.change(screen.getByLabelText(en['maintenance.ends']),
            { target: { value: '2026-08-20T18:00' } });
        await user.click(screen.getByText(en['common.save']));

        expect(await screen.findByText('ends_at must be after starts_at')).toBeInTheDocument();
    }, 15000);

    it('reports a load failure instead of showing an empty schedule', async () => {
        // An empty list and a failed fetch look identical, and one of them means
        // alerts are firing when the operator thinks they are suppressed.
        list.mockRejectedValue(new Error('boom'));
        renderPage();

        expect(await screen.findByText(en['maintenance.loadFailed'])).toBeInTheDocument();
    });
});
