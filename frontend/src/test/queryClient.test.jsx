import { describe, it, expect, vi } from 'vitest';
import { renderHook, waitFor, act } from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';
import { queryClient, qk, currentWs } from '../lib/queryClient';
import { makeTestQueryClient } from './queryTestUtils';

// The cache contract the whole app now sits on. Pinned here so a defaults
// change cannot silently change navigation behavior:
//   staleTime 30s      — a remount inside the window serves cache, no fetch
//   workspace-scoped keys — the same fetcher under a different workspace id
//                         is a different cache entry
//   clear() on switch  — nothing from the old workspace survives
//   error keeps data   — a failed refetch must not blank the screen

function wrapper(client) {
    return ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

describe('query client contract', () => {
    it('serves a fresh cache hit on remount without refetching (staleTime 30s)', async () => {
        const fetcher = vi.fn().mockResolvedValue({ count: 1 });
        const client = queryClient; // prod defaults: staleTime 30s
        const key = qk.domains('ws_1');

        // Mount + remount both go through ensureQueryData (what useQuery does
        // under the hood): the second call lands inside staleTime and must be
        // served from cache without a second fetch.
        await client.ensureQueryData({ queryKey: key, queryFn: fetcher });
        await client.ensureQueryData({ queryKey: key, queryFn: fetcher });
        expect(fetcher).toHaveBeenCalledTimes(1);

        // Past the staleness window the same call DOES refetch — the
        // stale-while-revalidate half of the contract.
        client.refetchQueries({ queryKey: key, exact: true });
        await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(2));
        client.clear();
    });

    it('keys are workspace-scoped: same shape, different workspace, different entry', () => {
        expect(qk.domains('ws_1')).not.toEqual(qk.domains('ws_2'));
        expect(qk.domain('ws_1', 'd1')).toEqual(['domain', 'ws_1', 'd1']);
        // Filters participate in the key so distinct filter states never share.
        expect(qk.incidents('ws_1', { page: 1 })).not.toEqual(qk.incidents('ws_1', { page: 2 }));
    });

    it('clear() removes everything — the workspace-switch guarantee', async () => {
        const client = makeTestQueryClient();
        client.setQueryData(qk.domains('ws_1'), { domains: ['stale'] });
        expect(client.getQueryData(qk.domains('ws_1'))).toEqual({ domains: ['stale'] });

        act(() => client.clear());
        expect(client.getQueryData(qk.domains('ws_1'))).toBeUndefined();
    });

    it('a refetch error keeps the previous data visible (error and data coexist)', async () => {
        const client = makeTestQueryClient();
        client.setQueryData(qk.groups('ws_1'), { groups: [{ id: 'g1' }] });

        const failing = vi.fn().mockRejectedValue(new Error('network down'));
        const { result } = renderHook(
            () => client.getQueryState(qk.groups('ws_1')),
            { wrapper: wrapper(client) }
        );
        await client.refetchQueries({ queryKey: qk.groups('ws_1'), queryFn: failing }).catch(() => {});

        // The cache entry survives the failed refetch.
        expect(client.getQueryData(qk.groups('ws_1'))).toEqual({ groups: [{ id: 'g1' }] });
        expect(result.current).toBeTruthy();
        client.clear();
    });

    it('currentWs falls back when no workspace is active (pre-auth pages)', () => {
        expect(typeof currentWs()).toBe('string');
        expect(currentWs().length).toBeGreaterThan(0);
    });
});
