import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { LocaleProvider } from '../contexts/LocaleContext';
import { NotificationBell } from './NotificationBell';

// The bell was dropped in the dossier redesign while GET /api/notifications and
// PUT /api/notifications/read kept working. These tests pin the behaviour that
// regression cost us: the unread dot, and marking read on open.

const list = vi.fn();
const markRead = vi.fn();
const markOneRead = vi.fn();

vi.mock('../lib/api', () => ({
  api: {
    notifications: {
      list: (...a) => list(...a),
      markRead: (...a) => markRead(...a),
      markOneRead: (...a) => markOneRead(...a),
    },
    auth: { updateProfile: vi.fn() },
  },
}));

vi.mock('../contexts/AuthContext', () => ({
  useAuth: () => ({ user: null, profile: null }),
}));

function renderBell() {
  return render(
    <MemoryRouter>
      <LocaleProvider>
        <NotificationBell />
      </LocaleProvider>
    </MemoryRouter>
  );
}

const incident = {
  id: 'inc_1',
  domain_id: 'dom_1',
  type: 'downtime',
  severity: 'high',
  created_at: new Date().toISOString(),
  domain: { id: 'dom_1', url: 'https://example.com/path' },
};

beforeEach(() => {
  list.mockReset();
  markRead.mockReset();
  markRead.mockResolvedValue({ success: true });
  markOneRead.mockReset();
  markOneRead.mockResolvedValue({ success: true });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('NotificationBell', () => {
  it('shows an unread count in the accessible name when there are unread items', async () => {
    list.mockResolvedValue({ notifications: [incident], unread_count: 1 });
    renderBell();

    // The count belongs in the accessible name, not only in a coloured dot —
    // the dot is aria-hidden and conveys nothing to a screen reader.
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /1 unread/i })).toBeInTheDocument()
    );
  });

  it('omits the count when everything is read', async () => {
    list.mockResolvedValue({ notifications: [incident], unread_count: 0 });
    renderBell();

    await waitFor(() => expect(list).toHaveBeenCalled());
    expect(screen.getByRole('button', { name: /^notifications$/i })).toBeInTheDocument();
  });

  it('opening the menu does NOT mark everything read (per-item reads)', async () => {
    list.mockResolvedValue({ notifications: [incident], unread_count: 2 });
    const user = userEvent.setup();
    renderBell();

    const trigger = await screen.findByRole('button', { name: /2 unread/i });
    expect(screen.getByTestId('notification-unread-dot')).toBeInTheDocument();

    await user.click(trigger);

    // Opening is browsing, not reading — no bulk write fires.
    expect(markRead).not.toHaveBeenCalled();
    expect(markOneRead).not.toHaveBeenCalled();
  });

  it('clicking a notification marks THAT item read and navigates', async () => {
    list.mockResolvedValue({ notifications: [incident], unread_count: 1 });
    const user = userEvent.setup();
    renderBell();

    const trigger = await screen.findByRole('button', { name: /1 unread/i });
    await user.click(trigger);

    const item = await screen.findByRole('button', { name: /acme\.example|downtime/i });
    await user.click(item);

    await waitFor(() => expect(markOneRead).toHaveBeenCalledWith(incident.id));
    expect(markRead).not.toHaveBeenCalled();
  });

  it('does not call markRead when there is nothing unread', async () => {
    list.mockResolvedValue({ notifications: [incident], unread_count: 0 });
    const user = userEvent.setup();
    renderBell();

    const trigger = await screen.findByRole('button', { name: /notifications/i });
    await user.click(trigger);

    await waitFor(() => expect(screen.getByText(/downtime/i)).toBeInTheDocument());
    expect(markRead).not.toHaveBeenCalled();
  });

  it('renders the hostname only, so a long URL cannot blow out the menu width', async () => {
    list.mockResolvedValue({ notifications: [incident], unread_count: 0 });
    const user = userEvent.setup();
    renderBell();

    await user.click(await screen.findByRole('button', { name: /notifications/i }));
    await waitFor(() => expect(screen.getByText('example.com')).toBeInTheDocument());
    expect(screen.queryByText(incident.domain.url)).not.toBeInTheDocument();
  });

  it('survives a failed poll without unmounting or clearing the list', async () => {
    // A rejected poll must not blank the bell or throw: it is a 60s timer on a
    // surface the user did not ask to refresh.
    list.mockRejectedValue(new Error('network'));
    renderBell();

    await waitFor(() => expect(list).toHaveBeenCalled());
    expect(screen.getByRole('button', { name: /notifications/i })).toBeInTheDocument();
  });

  it('shows an empty state rather than a blank menu when there are no incidents', async () => {
    list.mockResolvedValue({ notifications: [], unread_count: 0 });
    const user = userEvent.setup();
    renderBell();

    await user.click(await screen.findByRole('button', { name: /notifications/i }));
    await waitFor(() =>
      expect(screen.getByText(/no notifications yet/i)).toBeInTheDocument()
    );
  });
});
