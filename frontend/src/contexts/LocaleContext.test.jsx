import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { LocaleProvider, useLocale } from './LocaleContext';

// LocaleProvider reads AuthContext and calls the API on locale change.
// Stub both so these tests exercise only locale behaviour: with no user,
// the provider settles on the default locale (en).
vi.mock('./AuthContext', () => ({
  useAuth: () => ({ user: null, profile: null }),
}));
vi.mock('../lib/api', () => ({
  api: { auth: { updateProfile: vi.fn() } },
}));

function Probe() {
  const { plural, t } = useLocale();
  return (
    <>
      <span data-testid="one">{plural(1, { one: 'domain', other: 'domains' })}</span>
      <span data-testid="many">{plural(3, { one: 'domain', other: 'domains' })}</span>
      <span data-testid="zero">{plural(0, { one: 'domain', other: 'domains' })}</span>
      <span data-testid="key">{t('nav.dashboard')}</span>
      <span data-testid="missing">{t('no.such.key')}</span>
    </>
  );
}

describe('plural', () => {
  it('uses the singular for exactly 1 in English', () => {
    render(
      <LocaleProvider>
        <Probe />
      </LocaleProvider>
    );
    expect(screen.getByTestId('one')).toHaveTextContent('domain');
    expect(screen.getByTestId('many')).toHaveTextContent('domains');
    // Zero takes the plural in English — "0 domains", not "0 domain".
    expect(screen.getByTestId('zero')).toHaveTextContent('domains');
  });
});

describe('t fallback chain', () => {
  it('resolves a known key and echoes an unknown one', () => {
    render(
      <LocaleProvider>
        <Probe />
      </LocaleProvider>
    );
    expect(screen.getByTestId('key')).toHaveTextContent('Dashboard');
    // A missing key renders as the key itself: visible enough to get noticed
    // and fixed, where a blank would be an invisible bug.
    expect(screen.getByTestId('missing')).toHaveTextContent('no.such.key');
  });
});
