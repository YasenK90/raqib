// Public status-page subscription — no session, so a plain fetch (not
// fetchApi, which attaches auth headers that would needlessly identify the
// visitor).
export async function subscribeToStatus(slug, email) {
    const res = await fetch(`/api/public/status/${encodeURIComponent(slug)}/subscribe`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
    });
    if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.message || 'Subscribe failed');
    }
    return res.json();
}
