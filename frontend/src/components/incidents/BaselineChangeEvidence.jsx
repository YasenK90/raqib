import React from 'react';
import { useLocale } from '../../contexts/LocaleContext';
import { formatDate } from '../../lib/format';

// EVIDENCE FOR THE REGISTRATION-LEVEL DETECTORS — dns_change, whois_change,
// domain_expiry. The defacement evidence is screenshots and signals; these
// incidents' evidence is two lists or a date, and an operator resolving "is
// this hijack real?" needs exactly that, side by side, with the machine
// values pinned LTR inside an RTL layout. Renders nothing for other types —
// the composition in DomainDetail stacks it unconditionally.

function HostList({ hosts }) {
    return (
        <ul className="space-y-0.5">
            {hosts.map((ns) => (
                <li key={ns} dir="ltr" className="font-mono text-[0.8rem] text-foreground">
                    {ns}
                </li>
            ))}
        </ul>
    );
}

export function BaselineChangeEvidence({ incident, className }) {
    const { t, locale } = useLocale();
    const details = incident?.details || {};

    if (incident?.type === 'dns_change' && (details.previous_nameservers || details.current_nameservers)) {
        return (
            <div className={className}>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div className="space-y-1">
                        <p className="font-mono text-[0.6875rem] uppercase tracking-(--tracking-badge) text-muted-foreground">
                            {t('incidents.evidence.previous')}
                        </p>
                        <HostList hosts={details.previous_nameservers || []} />
                    </div>
                    <div className="space-y-1">
                        <p className="font-mono text-[0.6875rem] uppercase tracking-(--tracking-badge) text-status-down">
                            {t('incidents.evidence.current')}
                        </p>
                        <HostList hosts={details.current_nameservers || []} />
                    </div>
                </div>
            </div>
        );
    }

    if (incident?.type === 'whois_change' && details.previous && details.current) {
        return (
            <div className={className}>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div className="space-y-1">
                        <p className="font-mono text-[0.6875rem] uppercase tracking-(--tracking-badge) text-muted-foreground">
                            {t('incidents.evidence.previous')}
                        </p>
                        <p className="text-sm text-foreground">{details.previous.registrar || '—'}</p>
                        <p className="font-mono text-[0.75rem] text-muted-foreground" dir="ltr">
                            {(details.previous.statuses || []).join(', ') || '—'}
                        </p>
                    </div>
                    <div className="space-y-1">
                        <p className="font-mono text-[0.6875rem] uppercase tracking-(--tracking-badge) text-status-down">
                            {t('incidents.evidence.current')}
                        </p>
                        <p className="text-sm text-foreground">{details.current.registrar || '—'}</p>
                        <p className="font-mono text-[0.75rem] text-muted-foreground" dir="ltr">
                            {(details.current.statuses || []).join(', ') || '—'}
                        </p>
                    </div>
                </div>
            </div>
        );
    }

    if (incident?.type === 'domain_expiry' && details.expires_at) {
        const days = details.days_remaining;
        return (
            <div className={className}>
                <div className="space-y-1">
                    <p className="font-mono text-[0.6875rem] uppercase tracking-(--tracking-badge) text-muted-foreground">
                        {t('incidents.evidence.expiresAt')}
                    </p>
                    <p dir="ltr" className="font-mono text-sm text-foreground">
                        {formatDate(details.expires_at, locale)}
                    </p>
                    {typeof days === 'number' && (
                        <p className="text-sm text-muted-foreground">
                            {days < 0
                                ? t('incidents.evidence.expired', { n: Math.abs(days) })
                                : t('incidents.evidence.expiresIn', { n: days })}
                        </p>
                    )}
                </div>
            </div>
        );
    }

    return null;
}
