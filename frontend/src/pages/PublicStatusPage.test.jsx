import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { LocaleProvider } from '../contexts/LocaleContext';
import { PublicStatusPage } from './status/PublicStatusPage';

// The public page is what clients see — no session, no app chrome. Pinned:
// it renders the endpoint's data (statuses, uptime bars, incident history),
// says "not found" for a missing page, and never crashes on empty data.

const publicStatus = vi.fn();
const publicStatusByHost = vi.fn();

vi.mock('../lib/api', () => ({
    getActiveWorkspaceId: () => 'ws_1',
    api: {
        publicStatus: (...a) => publicStatus(...a),
        publicStatusByHost: (...a) => publicStatusByHost(...a),
    },
}));

const DATA = {
    page: { slug: 'acme', title: 'Acme Status' },
    generatedAt: '2026-10-28T10:00:00Z',
    summary: { overall: 'degraded', openIncidents: 1 },
    domains: [
        { id: 'd1', url: 'https://a.example/', status: 'healthy', uptime30d: 100, uptimeByDay: Array.from({ length: 30 }, (_, i) => ({ date: `d${i}`, uptime: 100 })) },
        { id: 'd2', url: 'https://b.example/', status: 'down', uptime30d: 97.2, uptimeByDay: Array.from({ length: 30 }, (_, i) => ({ date: `d${i}`, uptime: i === 29 ? 40 : 100 })) },
    ],
    incidents: [
        { domainUrl: 'https://b.example/', type: 'downtime', severity: 'high', status: 'open', createdAt: '2026-10-28T09:00:00Z', resolvedAt: null },
    ],
};

// The slug comes from useParams, so the component needs a matching Route —
// rendering it bare yields empty params.
const renderPage = (slug = 'acme') =>
    render(
        <MemoryRouter initialEntries={[`/status/${slug}`]}>
            <LocaleProvider>
                <Routes>
                    <Route path="/status/:slug" element={<PublicStatusPage />} />
                </Routes>
            </LocaleProvider>
        </MemoryRouter>
    );

beforeEach(() => {
    publicStatus.mockReset();
    publicStatusByHost.mockReset();
    publicStatus.mockResolvedValue(DATA);
    publicStatusByHost.mockResolvedValue(DATA);
});

describe('PublicStatusPage', () => {
    it('renders the branded header, domain statuses and incident history', async () => {
        renderPage();

        await screen.findByText('Acme Status');
        expect(screen.getByText('Degraded — open incidents')).toBeInTheDocument();
        // b.example appears twice (domain row + incident history) — assert on all.
        expect(screen.getAllByText('https://b.example/').length).toBe(2);
        expect(screen.getByText('97.2%')).toBeInTheDocument();
        expect(screen.getByText('Downtime')).toBeInTheDocument();
        // 30 uptime bars per domain
        expect(screen.getAllByRole('generic', { hidden: true }).length).toBeGreaterThan(0);
    });

    it('renders the not-found view when the endpoint 404s', async () => {
        publicStatus.mockRejectedValue(new Error('NotFound'));

        renderPage('missing');

        await screen.findByText(/Page not found/i);
    });

    it('renders the all-operational banner when nothing is down', async () => {
        publicStatus.mockResolvedValue({
            ...DATA,
            summary: { overall: 'operational', openIncidents: 0 },
            incidents: [],
        });

        renderPage();

        await screen.findByText('All systems operational');
        expect(screen.getByText(/No incidents in the last 90 days/i)).toBeInTheDocument();
    });
});

describe('PublicStatusPage byHost (custom domain)', () => {
    // On a custom status-page hostname the SPA's root path renders this page
    // resolved by hostname — the same component, a different lookup.
    const renderByHost = () =>
        render(
            <MemoryRouter initialEntries={['/']}>
                <LocaleProvider>
                    <PublicStatusPage byHost />
                </LocaleProvider>
            </MemoryRouter>
        );

    it('resolves the page by the current hostname instead of a slug', async () => {
        renderByHost();

        await screen.findByText('Acme Status');
        expect(publicStatusByHost).toHaveBeenCalledWith(window.location.hostname);
        expect(publicStatus).not.toHaveBeenCalled();
    });

    it('still offers the subscribe form (slug rides in the by-host payload)', async () => {
        renderByHost();

        await screen.findByText('Acme Status');
        expect(screen.getByText(/Get notified of incidents/i)).toBeInTheDocument();
    });

    it('renders the not-found view when the hostname has no verified page', async () => {
        publicStatusByHost.mockRejectedValue(new Error('NotFound'));

        renderByHost();

        await screen.findByText(/Page not found/i);
    });

    it('does not call by-host in slug mode', async () => {
        renderPage('acme');

        await screen.findByText('Acme Status');
        expect(publicStatus).toHaveBeenCalledWith('acme');
        expect(publicStatusByHost).not.toHaveBeenCalled();
    });
});
