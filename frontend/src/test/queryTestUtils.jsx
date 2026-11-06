import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';

// Shared test wiring for the TanStack Query migration. Every page test wraps
// its render in a fresh QueryClient — a module-level one would leak cache
// between tests and make "does this page fetch on mount" unassertable.
//
// Test-tuned defaults (differ from the prod client in lib/queryClient.js):
//   retry: false        — failures surface immediately, no 3-attempt wait
//   gcTime: Infinity    — cache entries survive between renders in a test
//   staleTime: 0        — every refetch() actually hits the wire
export function makeTestQueryClient(overrides = {}) {
    return new QueryClient({
        defaultOptions: {
            queries: {
                retry: false,
                gcTime: Infinity,
                staleTime: 0,
                refetchOnWindowFocus: false,
            },
            mutations: { retry: false },
        },
        ...overrides,
    });
}

// renderWithProviders(ui, { queryClient, wrapper }) — pass a client to share
// one cache across renders (cache-hit tests); omit it for a fresh one.
export function renderWithProviders(ui, { queryClient = makeTestQueryClient(), ...options } = {}) {
    return {
        queryClient,
        ...render(
            <QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>,
            options
        ),
    };
}
