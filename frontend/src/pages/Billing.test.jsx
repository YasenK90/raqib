import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import { renderWithProviders } from '../test/queryTestUtils';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { LocaleProvider } from '../contexts/LocaleContext';
import { Billing } from './Billing';

// The checkout path ends in `window.location.href = <server-supplied URL>` —
// the one place the SPA leaves for another origin. Pinned: an https URL navigates,
// a non-https one is refused with a toast and no navigation, and a downgrade
// schedules instead of navigating.

const plans = vi.fn();
const current = vi.fn();
const invoices = vi.fn();
const checkout = vi.fn();
const refreshProfile = vi.fn();

vi.mock('../lib/api', () => ({
    getActiveWorkspaceId: () => 'ws_1',
    api: {
        billing: {
            plans: (...a) => plans(...a),
            current: (...a) => current(...a),
            invoices: (...a) => invoices(...a),
            checkout: (...a) => checkout(...a),
            cancel: vi.fn(),
            reactivate: vi.fn(),
        },
    },
}));

vi.mock('../contexts/AuthContext', () => ({
    useAuth: () => ({
        workspace: { id: 'ws_1', name: 'Acme', plan_tier: 'starter', subscription_status: 'active' },
        refreshProfile: (...a) => refreshProfile(...a),
        membership: { role: 'owner' },
        user: null,
        profile: null,
    }),
}));

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const PLANS = [
    { tier: 'starter', label: 'Starter', price: 0, currency: 'USD', max_domains: 10, whatsapp_alerts: false, pdf_reports: false },
    { tier: 'professional', label: 'Professional', price: 49, currency: 'USD', max_domains: 50, whatsapp_alerts: true, pdf_reports: true },
];

const BILLING = {
    plan_tier: 'starter',
    subscription_status: 'active',
    current_period_end: '2026-11-27T00:00:00Z',
    cancel_at_period_end: false,
    pending_plan_tier: null,
};

const renderPage = () =>
    renderWithProviders(
        <MemoryRouter>
            <LocaleProvider>
                <Billing />
            </LocaleProvider>
        </MemoryRouter>
    );

// jsdom cannot navigate; stand in a writable location and observe assignments.
const realLocation = window.location;
let assignedUrl = null;
beforeEach(() => {
    assignedUrl = null;
    delete window.location;
    window.location = {
        get href() { return assignedUrl ?? 'https://app.example/billing'; },
        set href(v) { assignedUrl = v; },
    };
});
afterEach(() => {
    window.location = realLocation;
    assignedUrl = null;
});

beforeEach(() => {
    plans.mockResolvedValue({ plans: Object.fromEntries(PLANS.map(p => [p.tier, p])) });
    current.mockResolvedValue({ billing: BILLING });
    invoices.mockResolvedValue({ invoices: [], pagination: { page: 1, pages: 1, total: 0 } });
    checkout.mockResolvedValue({});
});

describe('Billing checkout', () => {
    it('navigates to an https checkout URL returned by the server', async () => {
        const user = userEvent.setup();
        checkout.mockResolvedValue({ checkout_url: 'https://checkout.tap.company/charge/123' });

        renderPage();
        await user.click(await screen.findByRole('button', { name: /Upgrade to Professional/i }));
        await user.click(await screen.findByRole('button', { name: /Pay \$49\/mo/i }));

        await waitFor(() => {
            expect(assignedUrl).toBe('https://checkout.tap.company/charge/123');
        });
        expect(checkout).toHaveBeenCalledWith({ target_tier: 'professional', billing_cycle: 'monthly' });
    });

    it('refuses a non-https checkout URL without navigating', async () => {
        const user = userEvent.setup();
        checkout.mockResolvedValue({ checkout_url: 'javascript:alert(1)' });
        const { toast } = await import('sonner');

        renderPage();
        await user.click(await screen.findByRole('button', { name: /Upgrade to Professional/i }));
        await user.click(await screen.findByRole('button', { name: /Pay \$49\/mo/i }));

        await waitFor(() => {
            expect(toast.error).toHaveBeenCalled();
        });
        expect(assignedUrl).toBeNull();
    });

    it('schedules a downgrade without navigating', async () => {
        const user = userEvent.setup();
        // Current plan professional → the starter card offers a downgrade.
        current.mockResolvedValue({ billing: { ...BILLING, plan_tier: 'professional' } });
        checkout.mockResolvedValue({ downgrade_scheduled: true, effective_at: '2026-11-27T00:00:00Z' });
        const { toast } = await import('sonner');

        renderPage();
        await user.click(await screen.findByRole('button', { name: /Downgrade to Starter/i }));
        await user.click(await screen.findByRole('button', { name: /Schedule downgrade/i }));

        await waitFor(() => {
            expect(toast.success).toHaveBeenCalled();
        });
        expect(assignedUrl).toBeNull();
        expect(checkout).toHaveBeenCalledWith({ target_tier: 'starter', billing_cycle: 'monthly' });
    });
});
