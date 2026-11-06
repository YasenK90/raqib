import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { LocaleProvider } from '../../contexts/LocaleContext';
import { DomainAlertPreferences } from './DomainAlertPreferences';

// The card decides what the override payload carries. The backend shallow-merges
// `alert_prefs` over the workspace prefs, so the invariant under test: inherit
// saves null (clears the override), override saves exactly the fields the card
// owns — and nothing else, or an inherited field would silently get pinned.

const update = vi.fn();

vi.mock('../../lib/api', () => ({
    getActiveWorkspaceId: () => 'ws_1',
    api: {
        domains: { update: (...a) => update(...a) },
    },
}));

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const renderCard = (domain) =>
    render(
        <LocaleProvider>
            <DomainAlertPreferences domain={domain} onSaved={vi.fn()} />
        </LocaleProvider>
    );

const DOMAIN = {
    id: 'dom_1',
    url: 'https://acme.example/',
    alert_prefs: null,
};

beforeEach(() => {
    update.mockResolvedValue({ success: true });
});

describe('DomainAlertPreferences', () => {
    it('starts in inherit mode for a domain with no override', () => {
        renderCard(DOMAIN);

        // The inherit toggle is checked; override fields are hidden.
        const inherit = screen.getByLabelText(/Inherit workspace defaults/);
        expect(inherit.checked).toBe(true);
        expect(screen.queryByLabelText('Email')).not.toBeInTheDocument();
    });

    it('saves alert_prefs: null when inheriting', async () => {
        const user = userEvent.setup();
        renderCard(DOMAIN);

        await user.click(screen.getByRole('button', { name: /Save changes/i }));

        await waitFor(() => {
            expect(update).toHaveBeenCalledWith('dom_1', { alert_prefs: null });
        });
    });

    it('saves exactly the card-owned fields when overriding', async () => {
        const user = userEvent.setup();
        renderCard(DOMAIN);

        // Switch to override (uncheck "inherit"), then mute email.
        await user.click(screen.getByLabelText(/Inherit workspace defaults/));
        await user.click(screen.getByLabelText('Email'));
        await user.click(screen.getByRole('button', { name: /Save changes/i }));

        await waitFor(() => {
            expect(update).toHaveBeenCalledWith('dom_1', {
                alert_prefs: {
                    email: false,
                    whatsapp: true,
                    min_severity: 'low',
                    quiet_hours: null,
                },
            });
        });
    });

    it('re-hydrates from an existing override and saves null when switched back', async () => {
        const user = userEvent.setup();
        renderCard({ ...DOMAIN, alert_prefs: { min_severity: 'high', whatsapp: false } });

        // Override mode is on and shows the stored values.
        expect(screen.getByLabelText('WhatsApp')).not.toBeChecked();
        await user.click(screen.getByLabelText(/Inherit workspace defaults/));
        await user.click(screen.getByRole('button', { name: /Save changes/i }));

        await waitFor(() => {
            expect(update).toHaveBeenCalledWith('dom_1', { alert_prefs: null });
        });
    });
});
