import { useEffect, useRef } from 'react';
import { supabase } from './supabase';

// useIncidentStream — live incident updates over SSE.
//
// Browsers' EventSource cannot send Authorization headers, so this consumes
// the stream with fetch + ReadableStream (same wire format). The connection
// is torn down on unmount or auth change; onEvent fires per incident event.
// Failures are silent by design: the caller keeps its existing polling as the
// fallback, the stream only makes updates arrive sooner.

export function useIncidentStream({ domainId = null, onEvent }) {
    const onEventRef = useRef(onEvent);
    onEventRef.current = onEvent;

    useEffect(() => {
        let cancelled = false;
        const controller = new AbortController();

        (async () => {
            const { data: { session } } = await supabase.auth.getSession();
            if (!session || cancelled) return;

            const params = new URLSearchParams();
            if (domainId) params.set('domainId', domainId);
            const qs = params.toString();

            try {
                const res = await fetch(`/api/events/stream${qs ? `?${qs}` : ''}`, {
                    headers: { Authorization: `Bearer ${session.access_token}` },
                    signal: controller.signal,
                });
                if (!res.ok || !res.body) return;

                const reader = res.body.getReader();
                const decoder = new TextDecoder();
                let buffer = '';

                for (;;) {
                    const { done, value } = await reader.read();
                    if (done || cancelled) break;

                    buffer += decoder.decode(value, { stream: true });
                    // SSE frames are separated by a blank line.
                    const frames = buffer.split('\\n\\n');
                    buffer = frames.pop() || '';

                    for (const frame of frames) {
                        for (const line of frame.split('\\n')) {
                            if (!line.startsWith('data: ')) continue;
                            try {
                                const event = JSON.parse(line.slice(6));
                                onEventRef.current?.(event);
                            } catch {
                                // Malformed frame — skip.
                            }
                        }
                    }
                }
            } catch (err) {
                if (!cancelled && err.name !== 'AbortError') {
                    // Stream failed — polling remains the source of truth.
                    console.warn('Incident stream unavailable', err.message);
                }
            }
        })();

        return () => {
            cancelled = true;
            controller.abort();
        };
    }, [domainId]);
}
