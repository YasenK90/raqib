import React from 'react';
import { useLocale } from '../../contexts/LocaleContext';
import { Kicker } from '@/components/ui/kicker';

// Baseline beside the capture taken at detection.
//
// A defacement claim is only as good as the pair of images behind it, and the two
// are only comparable side by side — a single screenshot tells an operator nothing
// about what the page is supposed to look like. Both URLs are signed at read time
// and expire in an hour.
//
// The unavailable states are rendered explicitly rather than left blank. An empty
// region is indistinguishable from "no screenshot was expected", which is exactly
// how the storage bug that meant NO screenshot ever persisted stayed hidden.

function Shot({ label, url, missingLabel, alt }) {
    const { t } = useLocale();

    return (
        <figure className="min-w-0 flex-1 space-y-2">
            <figcaption className="font-mono text-[0.6875rem] uppercase tracking-(--tracking-badge) text-muted-foreground">
                {label}
            </figcaption>
            {url ? (
                <a
                    href={url}
                    target="_blank"
                    rel="noreferrer"
                    aria-label={t('incidents.evidence.openFull')}
                    className="block overflow-hidden border border-border transition-colors hover:border-muted-foreground/50 focus-visible:outline-2 focus-visible:outline-ring focus-visible:-outline-offset-2"
                >
                    <img src={url} alt={alt} className="block h-auto w-full" />
                </a>
            ) : (
                <p className="border border-dashed border-border p-4 font-mono text-[0.6875rem] text-muted-foreground">
                    {missingLabel}
                </p>
            )}
        </figure>
    );
}

export function IncidentEvidence({ incident, baselineUrl }) {
    const { t } = useLocale();

    const evidenceError = incident?.details?.evidence_error;
    const captureUrl = incident?.screenshot_url || null;

    // Only defacement has a meaningful before/after. A downtime incident has no
    // screenshot by design — there was nothing to photograph.
    if (incident?.type !== 'defacement') {
        return evidenceError ? (
            <p className="font-mono text-[0.6875rem] text-status-warning">
                {t('incidents.evidenceUnavailable')}
            </p>
        ) : null;
    }

    return (
        <section className="space-y-2 pt-1">
            <Kicker>{t('incidents.evidence.heading')}</Kicker>

            <div className="flex flex-wrap gap-4 sm:flex-nowrap">
                <Shot
                    label={t('incidents.evidence.baseline')}
                    url={baselineUrl}
                    missingLabel={t('incidents.evidence.noBaseline')}
                    alt={t('incidents.evidence.baseline')}
                />
                <Shot
                    label={t('incidents.evidence.captured')}
                    url={captureUrl}
                    missingLabel={t('incidents.evidence.noCapture')}
                    alt={t('incidents.evidence.captured')}
                />
            </div>

            {evidenceError && (
                <p className="font-mono text-[0.6875rem] text-status-warning">
                    {t('incidents.evidenceUnavailable')}
                </p>
            )}
        </section>
    );
}
