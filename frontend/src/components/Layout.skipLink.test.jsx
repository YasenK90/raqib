import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { LocaleProvider } from '../contexts/LocaleContext';
import { Layout } from './Layout';

// The redesign dropped the skip link while leaving <main id="main-content"> in
// place, so keyboard and screen-reader users had no way past the sidebar. This
// pins it back: present, first in DOM order, and pointing at a real target.

vi.mock('../contexts/AuthContext', () => ({
  useAuth: () => ({
    user: { email: 'operator@example.com' },
    profile: null,
    workspace: { id: 'ws_1', name: 'Test Workspace', plan_tier: 'starter' },
    workspaces: [],
    isAdmin: false,
    logout: vi.fn(),
    switchWorkspace: vi.fn(),
  }),
}));

vi.mock('../lib/api', () => ({
  api: {
    // TrialBanner and NotificationBell both fetch on mount; neither is under
    // test here, so resolve them into their quiet states.
    billing: { current: () => Promise.resolve({ billing_status: 'active' }) },
    notifications: {
      list: () => Promise.resolve({ notifications: [], unread_count: 0 }),
      markRead: vi.fn(),
    },
    auth: { updateProfile: vi.fn() },
  },
}));

function renderLayout() {
  return render(
    <MemoryRouter>
      <LocaleProvider>
        <Layout />
      </LocaleProvider>
    </MemoryRouter>
  );
}

describe('Layout skip-to-content link', () => {
  it('renders a skip link targeting the main landmark', () => {
    renderLayout();
    const skip = screen.getByRole('link', { name: /skip to content/i });
    expect(skip).toHaveAttribute('href', '#main-content');
  });

  it('has a target that actually exists', () => {
    const { container } = renderLayout();
    // A skip link pointing at a missing id is worse than none: focus goes
    // nowhere and the user cannot tell.
    expect(container.querySelector('#main-content')).not.toBeNull();
  });

  it('is the first focusable element on the page', () => {
    const { container } = renderLayout();
    const focusable = container.querySelectorAll(
      'a[href], button, input, select, textarea, [tabindex]:not([tabindex="-1"])'
    );
    expect(focusable[0]).toHaveAccessibleName(/skip to content/i);
  });

  it('is visually hidden until focused', () => {
    renderLayout();
    // sr-only keeps it out of the visual layout; focus: variants reveal it.
    // Without sr-only it would be a permanent stray link in the corner.
    const skip = screen.getByRole('link', { name: /skip to content/i });
    expect(skip.className).toContain('sr-only');
    expect(skip.className).toContain('focus:not-sr-only');
  });
});
