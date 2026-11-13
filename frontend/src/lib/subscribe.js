// Public status-page subscription — no session, so a plain fetch (not
// fetchApi, which attaches auth headers that would needlessly identify the
// visitor).
export async function subscribeToStatus(slug, email, whatsappNumber) {
    const res = await fetch(`/api/public/status/${encodeURIComponent(slug)}/subscribe`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            email,
            // An empty field means "email only" — omitted server-side.
            whatsapp_number: whatsappNumber ? whatsappNumber.trim() : undefined,
        }),
    });
    if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.message || 'Subscribe failed');
    }
    return res.json();
}
