import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { LocaleProvider, useLocale } from './LocaleContext';

// A logged-in user whose server profile says Arabic. This matters: with
// `user: null` the provider takes its logout branch, which deliberately
// resets to English and clears the cache so one user's language preference
// cannot leak to the next person on a shared browser.
vi.mock('./AuthContext', () => ({
  useAuth: () => ({ user: { id: 'u1' }, profile: { locale: 'ar' } }),
}));
vi.mock('../lib/api', () => ({
  api: { auth: { updateProfile: vi.fn() } },
}));

function Probe() {
  const { locale, dir } = useLocale();
  return <span data-testid="state">{`${locale}/${dir}`}</span>;
}

describe('locale resolution', () => {
  beforeEach(() => localStorage.clear());

  it('applies the server profile locale and flips document dir/lang', () => {
    render(
      <LocaleProvider>
        <Probe />
      </LocaleProvider>
    );
    expect(screen.getByTestId('state')).toHaveTextContent('ar/rtl');
    expect(document.documentElement).toHaveAttribute('dir', 'rtl');
    expect(document.documentElement).toHaveAttribute('lang', 'ar');
  });

  it('caches the resolved locale so a reload has no flash of English', () => {
    render(
      <LocaleProvider>
        <Probe />
      </LocaleProvider>
    );
    expect(localStorage.getItem('sentinel:locale')).toBe('ar');
  });
});
