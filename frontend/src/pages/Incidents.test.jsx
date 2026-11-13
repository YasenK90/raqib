import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen } from '@testing-library/react';
import { renderWithProviders } from '../test/queryTestUtils';
import { MemoryRouter } from 'react-router-dom';
import { LocaleProvider } from '../contexts/LocaleContext';
import { Incidents } from './Incidents';

// The incidents list is read-only by design (actions live on the domain page),
// so what is pinned: the query contract (pagination params), and that every
// incident type — including the newest detectors — renders a translated label
// rather than the API's raw snake_case value.

const list = vi.fn();

vi.mock('../lib/api', () => ({
    getActiveWorkspaceId: () => 'ws_1',
    api: {
        incidents: { list: (...a) => list(...a) },
    },
}));

const renderPage = () =>
    renderWithProviders(
        <MemoryRouter>
            <LocaleProvider>
                <Incidents />
            </LocaleProvider>
        </MemoryRouter>
    );

const INCIDENT = (overrides = {}) => ({
    id: 'inc_1',
    type: 'downtime',
    severity: 'high',
    status: 'open',
    occurrence_count: 1,
    created_at: '2026-10-27T10:00:00Z',
    details: { status_code: 503 },
    domain: { id: 'dom_1', url: 'https://acme.example/' },
    ...overrides,
});

beforeEach(() => {
    list.mockResolvedValue({
        incidents: [],
        pagination: { page: 1, limit: 20, total: 0, totalPages: 0 },
    });
});

describe('Incidents page', () => {
    it('fetches with the pagination contract and renders rows', async () => {
        list.mockResolvedValueOnce({
            incidents: [INCIDENT()],
            pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
        });

        renderPage();

        await screen.findByText('https://acme.example/');
        expect(list).toHaveBeenCalledWith(expect.objectContaining({ page: 1, limit: 20 }));
        expect(screen.getByText('High')).toBeInTheDocument();
        expect(screen.getByText('Open')).toBeInTheDocument();
    });

    it('renders every detector type as a translated label', async () => {
        list.mockResolvedValueOnce({
            incidents: [
                INCIDENT({ id: 'i1', type: 'dns_change', severity: 'critical', status: 'open', domain: { id: 'd1', url: 'https://a.example/' } }),
                INCIDENT({ id: 'i2', type: 'domain_expiry', severity: 'medium', status: 'open', domain: { id: 'd2', url: 'https://b.example/' } }),
                INCIDENT({ id: 'i3', type: 'whois_change', severity: 'critical', status: 'open', domain: { id: 'd3', url: 'https://c.example/' } }),
            ],
            pagination: { page: 1, limit: 20, total: 3, totalPages: 1 },
        });

        renderPage();

        expect(await screen.findByText('DNS change')).toBeInTheDocument();
        expect(screen.getByText('Domain expiry')).toBeInTheDocument();
        expect(screen.getByText('Registration change')).toBeInTheDocument();
        // Raw snake_case never leaks.
        expect(screen.queryByText('dns_change')).not.toBeInTheDocument();
    });

    it('shows the occurrence count when detections folded into one incident', async () => {
        list.mockResolvedValueOnce({
            incidents: [INCIDENT({ occurrence_count: 3 })],
            pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
        });

        renderPage();

        await screen.findByText('Seen 3×');
    });

    it('renders a resolved incident with its resolution reason', async () => {
        list.mockResolvedValueOnce({
            incidents: [INCIDENT({ status: 'resolved', resolution: 'recovered' })],
            pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
        });

        renderPage();

        await screen.findByText('Recovered');
    });
});
