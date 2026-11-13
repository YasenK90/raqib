import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import { renderWithProviders } from '../test/queryTestUtils';
import { MemoryRouter } from 'react-router-dom';
import { LocaleProvider } from '../contexts/LocaleContext';
import { Invoices } from './Invoices';

// The invoices list is the money trail. Pinned: the page/limit contract on
// every fetch, page navigation feeding through, and the empty state instead
// of a bare table when no invoices exist.

const list = vi.fn();

vi.mock('../lib/api', () => ({
    getActiveWorkspaceId: () => 'ws_1',
    api: {
        billing: { invoices: (...a) => list(...a) },
    },
}));

const renderPage = () =>
    renderWithProviders(
        <MemoryRouter>
            <LocaleProvider>
                <Invoices />
            </LocaleProvider>
        </MemoryRouter>
    );

const INVOICE = {
    id: 'inv_1',
    amount: 49,
    currency: 'USD',
    status: 'paid',
    plan_tier: 'professional',
    description: 'Professional Plan — Monthly',
    paid_at: '2026-10-01T09:00:00Z',
    created_at: '2026-10-01T09:00:00Z',
    tap_charge_id: 'chg_1',
};

beforeEach(() => {
    list.mockResolvedValue({
        invoices: [INVOICE],
        pagination: { page: 1, pages: 1, total: 1 },
    });
});

describe('Invoices page', () => {
    it('fetches with the pagination contract and renders rows', async () => {
        renderPage();

        await screen.findByText('Professional Plan — Monthly');
        expect(list).toHaveBeenCalledWith({ page: 1, limit: 15 });
    });

    it('navigates to page 2 through the shared footer', async () => {
        const user = (await import('@testing-library/user-event')).default.setup();
        list.mockResolvedValue({
            invoices: [INVOICE],
            pagination: { page: 1, pages: 2, total: 11 },
        });

        renderPage();
        await screen.findByText(/Page 1 of 2/);
        await user.click(screen.getByRole('button', { name: 'Page 2' }));

        await waitFor(() => {
            expect(list).toHaveBeenCalledWith({ page: 2, limit: 15 });
        });
    });

    it('renders the empty state when no invoices exist', async () => {
        list.mockResolvedValue({
            invoices: [],
            pagination: { page: 1, pages: 0, total: 0 },
        });

        renderPage();
        await screen.findByText(/no invoices/i);
        // No pagination footer on a single empty page.
        expect(screen.queryByText(/Page 1 of/)).not.toBeInTheDocument();
    });
});
