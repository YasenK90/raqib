import { QueryClient } from '@tanstack/react-query';
import { getActiveWorkspaceId } from './api';

// ── Query client — the app's single data cache ──────────────────────────────
// One module-level client so AuthContext can clear it on workspace switch and
// SSE handlers can invalidate keys without prop drilling. Defaults match the
// hand-rolled behavior the app had before adoption:
//   staleTime 30s      — back-navigation inside half a minute is instant, the
//                        remount refetch the old code did every time is gone
//   retry 1            — one silent retry, then the error Alert (network
//                        blips shouldn't surface as user-facing failures)
//   refetchOnWindowFocus false — the hand-rolled code never did this; turning
//                        it on would surprise pages that hold dialogs open
//
// Every query key includes the workspace id (see qk below): the cache is
// keyed per workspace, so stale cross-workspace data is structurally
// impossible even before switchWorkspace clears the cache.
export const queryClient = new QueryClient({
    defaultOptions: {
        queries: {
            staleTime: 30_000,
            gcTime: 5 * 60_000,
            retry: 1,
            refetchOnWindowFocus: false,
        },
    },
});

// Workspace-scoped query keys. `ws` is captured at HOOK time, not key-build
// time, so a query created before a switch can never collide with one after.
export const qk = {
    dashboard: (ws) => ['dashboard', ws],
    domains: (ws) => ['domains', ws],
    domain: (ws, id) => ['domain', ws, id],
    groups: (ws) => ['groups', ws],
    incidents: (ws, filters) => ['incidents', ws, filters ?? null],
    maintenance: (ws) => ['maintenance', ws],
    billing: (ws) => ['billing', ws],
    invoices: (ws, page) => ['invoices', ws, page ?? 1],
    team: (ws) => ['team', ws],
    adminWorkspaces: (ws, page) => ['admin-workspaces', ws, page ?? 1],
    adminDomains: (ws, filters) => ['admin-domains', ws, filters ?? null],
    adminIncidents: (ws, filters) => ['admin-incidents', ws, filters ?? null],
};

// The workspace id most keys are built from. Read at hook call time so a
// page mounted before a switch keys its queries under the OLD workspace —
// and after switchWorkspace clears the cache, the refetch re-keys correctly.
export function currentWs() {
    return getActiveWorkspaceId() || 'default';
}
