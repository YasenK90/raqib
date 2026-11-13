import React from 'react';
import { useLocale } from '../../contexts/LocaleContext';

// VULNERABLE STACK EVIDENCE — what the incident claims and where it comes
// from: the CVE id links to the CISA KEV page (the catalog the alert policy
// is built on), the matched product/version come from the site's own
// fingerprint. LTR-pinned technical tokens, matching the other evidence views.

export function VulnerableStackEvidence({ incident, className }) {
    const { t } = useLocale();
    const details = incident.details || {};
    const kevUrl = details.cve_id
        ? `https://www.cisa.gov/known-exploited-vulnerabilities-catalog`
        : null;

    return (
        <div className={className}>
            <div className="flex flex-wrap items-baseline gap-2">
                {details.cve_id && (
                    <a
                        href={kevUrl}
                        target="_blank"
                        rel="noreferrer"
                        dir="ltr"
                        className="font-mono text-[0.85rem] font-semibold text-status-info no-underline hover:text-foreground"
                    >
                        {details.cve_id}
                    </a>
                )}
                {details.cvss != null && (
                    <span className="font-mono text-[0.75rem] text-muted-foreground" dir="ltr">
                        CVSS {details.cvss}
                    </span>
                )}
            </div>
            {details.title && (
                <p className="mt-1 text-sm text-foreground">{details.title}</p>
            )}
            <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 font-mono text-[0.8rem] text-muted-foreground" dir="ltr">
                {details.product && (
                    <span>
                        {t('incidents.stackEvidence.product')}:{' '}
                        <span className="text-foreground">
                            {details.product}
                            {details.matched_version ? ` ${details.matched_version}` : ''}
                        </span>
                    </span>
                )}
                {details.kev && (
                    <span className="text-status-down">{t('incidents.stackEvidence.kev')}</span>
                )}
            </div>
            <p className="mt-2 text-[0.8rem] text-muted-foreground">
                {t('incidents.stackEvidence.hint')}
            </p>
        </div>
    );
}
