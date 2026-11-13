import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { LocaleProvider } from '../../contexts/LocaleContext';
import { Heartbeats } from './Heartbeats';

// Heartbeats = cron monitoring for the customer's own jobs. Pinned: the
// status derivation (healthy/late), the one-time ping URL display, and the
// create flow's payload.

const list = vi.fn();
const create = vi.fn();

vi.mock('../../lib/api', () => ({
    getActiveWorkspaceId: () => 'ws_1',
    api: {
        heartbeats: {
            list: (...a) => list(...a),
            create: (...a) => create(...a),
            update: vi.fn(),
            remove: vi.fn(),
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

const HEARTBEATS = [
    { id: 'hb_1', name: 'nightly backup', prefix: 'hb_1a2b3c', period_s: 3600, grace_s: 600, last_ping_at: new Date(Date.now() - 600000).toISOString(), is_active: true },
    { id: 'hb_2', name: 'report generator', prefix: 'hb_9z8y7x', period_s: 86400, grace_s: 3600, last_ping_at: new Date(Date.now() - 3 * 86400000).toISOString(), is_active: true },
];

const renderCard = () =>
    render(
        <LocaleProvider>
            <Heartbeats />
        </LocaleProvider>
    );

beforeEach(() => {
    vi.clearAllMocks();
    list.mockResolvedValue({ heartbeats: HEARTBEATS });
    create.mockResolvedValue({
        heartbeat: { id: 'hb_3', name: 'sync job', prefix: 'hb_5e6f7g', created_at: '2026-10-28T00:00:00Z' },
        pingUrl: '/api/heartbeats/hb_abc123',
    });
});

describe('Heartbeats', () => {
    it('renders heartbeats with derived status (healthy vs late)', async () => {
        renderCard();

        await screen.findByText('nightly backup');
        expect(screen.getByText('report generator')).toBeInTheDocument();
        // hb_1 pinged 10 min ago against 3600s period → healthy.
        // hb_2 pinged 3 days ago against 86400s period → late.
        expect(screen.getByText(/Healthy/i)).toBeInTheDocument();
        expect(screen.getByText(/Late/i)).toBeInTheDocument();
    });

    it('shows the ping URL exactly once after creation', async () => {
        const user = userEvent.setup();
        renderCard();

        await user.type(screen.getByLabelText(/Heartbeat name/i), 'sync job');
        await user.click(screen.getByRole('button', { name: /Create heartbeat/i }));

        await waitFor(() => {
            expect(create).toHaveBeenCalledWith({ name: 'sync job', period_s: 3600, grace_s: 600 });
        });
        expect(screen.getByText(/hb_abc123/)).toBeInTheDocument();
    });

    it('renders the empty state for a workspace with no heartbeats', async () => {
        list.mockResolvedValue({ heartbeats: [] });

        renderCard();
        await screen.findByText(/no heartbeats yet/i);
    });
});
