import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { LocaleProvider } from '../../contexts/LocaleContext';
import { OnCallSchedule } from './OnCallSchedule';

// The on-call editor: members come from the workspace roster, the schedule
// toggles on/off, and the rotation start pins when week 0 begins.

const get = vi.fn();
const update = vi.fn();

vi.mock('../../lib/api', () => ({
    getActiveWorkspaceId: () => 'ws_1',
    api: {
        oncall: {
            get: (...a) => get(...a),
            update: (...a) => update(...a),
        },
    },
}));

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const AUTH = {
    workspace: { id: 'ws_1', name: 'Acme', locale: 'en' },
    membership: { role: 'owner' },
    profile: null,
    user: { id: 'usr_1' },
};

vi.mock('../../contexts/AuthContext', () => ({
    useAuth: () => AUTH,
}));

const renderCard = () =>
    render(
        <LocaleProvider>
            <OnCallSchedule />
        </LocaleProvider>
    );

const ROSTER = {
    schedule: {
        enabled: true,
        members: [
            { user_id: 'u1', email: 'ahmed@acme.example', whatsapp_number: '+971500000001' },
            { user_id: 'u2', email: 'sara@acme.example', whatsapp_number: null },
        ],
        starts_at: '2026-10-01T00:00:00Z',
    },
    members: [
        { user_id: 'u1', role: 'owner', email: 'ahmed@acme.example', whatsapp_number: '+971500000001' },
        { user_id: 'u2', role: 'member', email: 'sara@acme.example', whatsapp_number: null },
    ],
};

beforeEach(() => {
    vi.clearAllMocks();
    update.mockResolvedValue({ schedule: ROSTER.schedule });
});

describe('OnCallSchedule', () => {
    it('renders the roster with roles and the rotation state', async () => {
        get.mockResolvedValue(ROSTER);

        renderCard();

        await screen.findByText('ahmed@acme.example');
        expect(screen.getByText('sara@acme.example')).toBeInTheDocument();
        expect(screen.getByText('On-call rotation enabled')).toBeInTheDocument();
    });

    it('saves the rotation order (top of the list is week 0)', async () => {
        const user = userEvent.setup();
        get.mockResolvedValue(ROSTER);

        renderCard();

        await screen.findByText('ahmed@acme.example');
        await user.click(screen.getByRole('button', { name: /Save schedule/i }));

        await waitFor(() => {
            expect(update).toHaveBeenCalledWith(expect.objectContaining({
                enabled: true,
                members: [
                    { user_id: 'u1', email: 'ahmed@acme.example', whatsapp_number: '+971500000001' },
                    { user_id: 'u2', email: 'sara@acme.example', whatsapp_number: null },
                ],
            }));
        });
    });

    it('shows the disabled state and saves the enabled toggle', async () => {
        const user = userEvent.setup();
        get.mockResolvedValue({
            schedule: { enabled: false, members: [], starts_at: '2026-10-01T00:00:00Z' },
            members: ROSTER.members,
        });

        renderCard();

        const toggle = await screen.findByRole('checkbox');
        expect(toggle.checked).toBe(false);

        await user.click(toggle);
        await user.click(screen.getByRole('button', { name: /Save schedule/i }));

        await waitFor(() => {
            expect(update).toHaveBeenCalledWith(expect.objectContaining({ enabled: true }));
        });
    });
});
