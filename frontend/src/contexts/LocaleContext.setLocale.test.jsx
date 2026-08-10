import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { LocaleProvider, useLocale } from './LocaleContext';
import { api } from '../lib/api';

// A logged-in user whose stored preference is English. The tests below change
// it, which is the path Settings' display-language selector takes.
vi.mock('./AuthContext', () => ({
  useAuth: () => ({ user: { id: 'u1' }, profile: { locale: 'en' } }),
}));
vi.mock('../lib/api', () => ({
  api: { auth: { updateProfile: vi.fn() } },
}));

// Driven through a rendered button rather than by capturing setLocale into an
// outer variable: assigning during render is a render side effect, and eslint
// rejects it for good reason.
function Probe() {
  const { locale, setLocale } = useLocale();
  return (
    <>
      <span data-testid="locale">{locale}</span>
      <button onClick={() => setLocale('ar').catch(() => {})}>to-ar</button>
      <button onClick={() => setLocale('fr').catch(() => {})}>to-fr</button>
    </>
  );
}

const renderProvider = () =>
  render(
    <LocaleProvider>
      <Probe />
    </LocaleProvider>
  );

describe('setLocale', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
  });

  it('switches immediately rather than waiting for the write', async () => {
    // A language toggle that lags a network round-trip feels broken, so the
    // override applies before the request resolves.
    api.auth.updateProfile.mockResolvedValue({});
    renderProvider();
    expect(screen.getByTestId('locale')).toHaveTextContent('en');

    fireEvent.click(screen.getByText('to-ar'));

    await waitFor(() =>
      expect(screen.getByTestId('locale')).toHaveTextContent('ar')
    );
    expect(api.auth.updateProfile).toHaveBeenCalledWith({ locale: 'ar' });
  });

  it('outlives the request, since updateProfile does not refresh the profile', async () => {
    // profile.locale stays 'en' in this mock even after a successful write —
    // exactly what happens in the app until the next /auth/me. If the override
    // did not persist, the UI would snap back to English a render later.
    api.auth.updateProfile.mockResolvedValue({});
    renderProvider();

    fireEvent.click(screen.getByText('to-ar'));

    await waitFor(() =>
      expect(localStorage.getItem('sentinel:locale')).toBe('ar')
    );
    expect(screen.getByTestId('locale')).toHaveTextContent('ar');
  });

  it('rolls back when the write fails', async () => {
    api.auth.updateProfile.mockRejectedValue(new Error('offline'));
    renderProvider();

    fireEvent.click(screen.getByText('to-ar'));

    // Settings surfaces the rejection as a toast; the UI must not be left
    // claiming a preference the server never stored.
    await waitFor(() =>
      expect(screen.getByTestId('locale')).toHaveTextContent('en')
    );
  });

  it('ignores an unsupported locale without calling the API', async () => {
    renderProvider();
    fireEvent.click(screen.getByText('to-fr'));

    await waitFor(() =>
      expect(api.auth.updateProfile).not.toHaveBeenCalled()
    );
    expect(screen.getByTestId('locale')).toHaveTextContent('en');
  });
});
