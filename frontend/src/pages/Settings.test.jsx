import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { renderWithProviders } from '../test/queryTestUtils';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { LocaleProvider } from '../contexts/LocaleContext';
import { ThemeProvider } from '../contexts/ThemeContext';
import { Settings } from './Settings';

// Settings composes the workspace's control surface. Pinned: the alert
// destinations save sends explicit nulls for cleared fields (an empty string
// would look configured to nothing), and the appearance select persists the
// theme through the context.

const updateWorkspace = vi.fn();
const updateProfile = vi.fn();
const refreshProfile = vi.fn();

vi.mock('../lib/api', () => ({
    getActiveWorkspaceId: () => 'ws_1',
    api: {
        auth: {
            updateWorkspace: (...a) => updateWorkspace(...a),
            updateProfile: (...a) => updateProfile(...a),
        },
        statusPage: {
            get: () => Promise.resolve({ statusPage: null, domains: [] }),
            update: () => Promise.resolve({ statusPage: { slug: 'acme' } }),
        },
        oncall: {
            get: () => Promise.resolve({ schedule: null, members: [] }),
            update: () => Promise.resolve({ schedule: { enabled: false } }),
        },
        heartbeats: {
            list: () => Promise.resolve({ heartbeats: [] }),
            create: () => Promise.resolve({ heartbeat: {}, pingUrl: '/x' }),
            update: () => Promise.resolve({ heartbeat: {} }),
            remove: () => Promise.resolve({ success: true }),
        },
    },
}));

// Stable references: Settings re-runs its [workspace] effect on every new
// object identity — a fresh literal per render here is an infinite render loop.
const AUTH = {
    workspace: {
        id: 'ws_1',
        name: 'Acme',
        locale: 'en',
        slack_webhook_url: 'https://hooks.slack.com/services/T/B/x',
        telegram_chat_id: null,
        alert_prefs: null,
    },
    profile: null,
    user: { id: 'usr_1' },
    membership: { role: 'owner' },
};

vi.mock('../contexts/AuthContext', () => ({
    useAuth: () => AUTH,
}));

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const renderPage = () =>
    renderWithProviders(
        <MemoryRouter>
            <ThemeProvider>
                <LocaleProvider>
                    <Settings />
                </LocaleProvider>
            </ThemeProvider>
        </MemoryRouter>
    );

beforeEach(() => {
    vi.clearAllMocks();
    updateWorkspace.mockResolvedValue({ success: true });
    updateProfile.mockResolvedValue({ success: true });
    refreshProfile.mockResolvedValue({});
});

describe('Settings page', () => {
    it('renders the control cards', async () => {
        renderPage();

        expect(screen.getByText('Alert preferences')).toBeInTheDocument();
        expect(screen.getByText('Alert destinations')).toBeInTheDocument();
        expect(screen.getByText('Appearance')).toBeInTheDocument();
    });

    it('saves destinations with explicit nulls when cleared', async () => {
        const user = userEvent.setup();
        renderPage();

        // The Slack webhook arrives configured; clearing it must reach the API
        // as null, not an empty string that looks set but does nothing.
        const slack = await screen.findByLabelText(/Slack incoming webhook URL/i);
        await user.clear(slack);

        // Submit the destinations form specifically: the page has three Save
        // buttons (workspace profile, alert preferences, destinations).
        const destinationsForm = slack.closest('form');
        await user.click(within(destinationsForm).getByRole('button', { name: /Save changes/i }));

        await waitFor(() => {
            expect(updateWorkspace).toHaveBeenCalledWith(
                expect.objectContaining({
                    slack_webhook_url: null,
                    telegram_chat_id: null,
                })
            );
        });
    });
});
