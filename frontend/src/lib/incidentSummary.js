// One-line incident summary, shared by the incident list and the domain page.
//
// It exists to stop the UI naming the wrong detector. Defacement used to render
// "Visual variance: X%" unconditionally, which was fine while the screenshot hash
// was the only signal. Now that content detection can raise a defacement on its
// own, that line would report a sub-threshold variance figure — say 3.2% — as the
// reason for a critical incident, implying the visual check fired when it did not.
//
// `details.detected_by` is the authority. Incidents recorded before content
// detection existed have no such field and were all visual, so its absence means
// visual.

/**
 * @param {Object} incident — as returned by the API
 * @param {(key: string, params?: Object) => string} t
 * @returns {string} a single line, never empty for a known type
 */
export function incidentSummary(incident, t) {
    if (!incident) return '';

    const details = incident.details || {};

    switch (incident.type) {
        case 'downtime':
            return t('incidents.statusCode', {
                code: details.status_code || t('incidents.timeout'),
            });

        case 'ssl_expiry':
        case 'ssl_warning':
            return details.message || '';

        case 'dns_change':
            return t('incidents.dnsChangeSummary');

        case 'domain_expiry':
            return details.expired
                ? t('incidents.domainExpired')
                : t('incidents.domainExpiring', { n: details.days_remaining ?? '?' });

        case 'whois_change':
            return t('incidents.whoisChangeSummary');

        case 'vulnerable_stack':
            return t('incidents.vulnerableStackSummary');

        case 'defacement': {
            const detectedBy = details.detected_by;
            const visual = !Array.isArray(detectedBy) || detectedBy.includes('visual_hash');

            if (visual && details.variance != null) {
                return t('incidents.variance', { value: details.variance.toFixed(1) });
            }

            // Content-only: lead with the strongest signal, which is the thing an
            // operator actually needs to see first.
            const signals = Array.isArray(details.signals) ? details.signals : [];
            const rank = { high: 0, medium: 1, low: 2 };
            const strongest = [...signals].sort(
                (a, b) => (rank[a.confidence] ?? 3) - (rank[b.confidence] ?? 3)
            )[0];

            if (strongest) return t(`incidents.signal.${strongest.code}`);
            return t('incidents.signal.none');
        }

        default:
            return details.message || '';
    }
}

/** The detectors that raised this incident, for a "Detected by" line. */
export function detectedBy(incident) {
    const recorded = incident?.details?.detected_by;
    if (Array.isArray(recorded) && recorded.length > 0) return recorded;
    // Legacy defacements predate the field and were all visual.
    return incident?.type === 'defacement' ? ['visual_hash'] : [];
}
