import { useCallback, useEffect, useRef, useState } from 'react';

// ── useApiQuery — the shared list/detail fetch pattern ──────────────────────
// Every page used to hand-roll the same ~20 lines: loading flag, error
// string, a useCallback fetch, a mount effect, and a cancellation race.
// This hook is that pattern, once: mount-fetch, unmount guard, refetch for
// post-mutation refreshes, and setData for optimistic updates.
//
// The error is stored RAW — derive the localized message at render time
// (`error && t('x.loadFailed')`), so a locale switch re-renders correctly
// instead of freezing the string that happened to be current at fetch time.
//
//   const { data, loading, error, refetch, setData } = useApiQuery(
//       () => api.incidents.list({ page, filters }),
//       [page, filters]
//   );
//
// `refetch` re-runs the fetcher with the same args (post-mutation refresh);
// it resolves with the payload (or undefined on failure) when the caller
// needs the value. `setData` accepts a value or an updater function.
// `refetch({ background: true })` skips the loading flag — for out-of-band
// refreshes (SSE stream events) where flashing the skeleton per event would
// be worse than a moment of stale data.
export function useApiQuery(fetcher, deps = []) {
    const [state, setState] = useState({ data: null, loading: true, error: null });
    const mounted = useRef(true);
    const fetcherRef = useRef(fetcher);
    fetcherRef.current = fetcher;

    useEffect(() => () => { mounted.current = false; }, []);

    const run = useCallback(async ({ background = false } = {}) => {
        if (!background) setState((s) => ({ ...s, loading: true, error: null }));
        try {
            const data = await fetcherRef.current();
            if (mounted.current) setState({ data, loading: false, error: null });
            return data;
        } catch (err) {
            if (mounted.current) setState({ data: null, loading: false, error: err });
            return undefined;
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, deps);

    // Mount + re-fetch whenever the deps change (page, filters, locale…).
    useEffect(() => { run(); }, [run]);

    const setData = useCallback((updater) => {
        setState((s) => ({
            ...s,
            data: typeof updater === 'function' ? updater(s.data) : updater,
        }));
    }, []);

    return { ...state, refetch: run, setData };
}
