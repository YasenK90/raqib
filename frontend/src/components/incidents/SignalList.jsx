import React from 'react';
import { useLocale } from '../../contexts/LocaleContext';
import { Badge } from '@/components/ui/badge';
import { Kicker } from '@/components/ui/kicker';

// Renders the named observations the content detector recorded on an incident.
//
// This exists because the detector deliberately does not conclude "malicious" —
// it reports what changed, and the policy layer scores it. That only helps an
// operator if the UI shows the same breakdown, so this component is the reason
// the split was worth making: an alert that says "iframe from a host not seen
// before" is actionable, one that says "content changed" is not.

const CONFIDENCE_VARIANT = {
    high: 'down',
    medium: 'warning',
    low: 'info',
};

/** Signals are ordered by how much they should worry you, not by insertion. */
const CONFIDENCE_RANK = { high: 0, medium: 1, low: 2 };

function joinHosts(hosts) {
    return (hosts || []).slice(0, 6).join(', ');
}

/**
 * The one line of detail that matters for each signal code.
 *
 * Deliberately not a generic key/value dump of `detail`: an operator scanning an
 * incident needs the host, the count or the direction of the change, and burying
 * that in JSON is how evidence becomes unreadable.
 */
function signalDetail(signal, t) {
    const d = signal.detail || {};

    switch (signal.code) {
        case 'script_host_added':
        case 'iframe_injected':
        case 'external_domain_added':
            if (d.untrusted?.length) {
                return t('incidents.signal.detail.untrusted', { hosts: joinHosts(d.untrusted) });
            }
            if (d.trusted) return t('incidents.signal.detail.trusted');
            return d.hosts?.length ? t('incidents.signal.detail.hosts', { hosts: joinHosts(d.hosts) }) : null;

        case 'form_action_changed':
            return joinHosts(d.offSite?.length ? d.offSite : d.hosts)
                ? t('incidents.signal.detail.hosts', {
                    hosts: joinHosts(d.offSite?.length ? d.offSite : d.hosts),
                })
                : null;

        case 'redirect_target_changed':
        case 'canonical_changed':
        case 'meta_robots_changed':
        case 'title_changed':
            return t('incidents.signal.detail.fromTo', {
                from: d.from ?? '—',
                to: d.to ?? '—',
            });

        case 'hidden_link_block':
            return t('incidents.signal.detail.hiddenAdded', { count: d.added, total: d.total });

        case 'text_similarity_drop':
        case 'visible_text_changed':
            return d.similarity == null
                ? null
                : t('incidents.signal.detail.similarity', { value: Math.round(d.similarity * 100) });

        case 'dom_structure_drift':
            return t('incidents.signal.detail.tagCount', {
                before: d.tagCountBefore ?? '—',
                after: d.tagCountAfter ?? '—',
            });

        case 'script_src_added':
        case 'script_src_removed':
        case 'iframe_src_added':
            return joinHosts(d.srcs) || null;

        default:
            return null;
    }
}

export function SignalList({ signals, detectedBy, score, threshold, className }) {
    const { t } = useLocale();
    const list = Array.isArray(signals) ? signals : [];

    if (list.length === 0 && !detectedBy?.length) return null;

    const ordered = [...list].sort(
        (a, b) => (CONFIDENCE_RANK[a.confidence] ?? 3) - (CONFIDENCE_RANK[b.confidence] ?? 3)
    );

    return (
        <section className={className}>
            <Kicker>{t('incidents.signal.heading')}</Kicker>

            {detectedBy?.length > 0 && (
                <p className="mt-3 font-mono text-[0.6875rem] uppercase tracking-(--tracking-badge) text-muted-foreground">
                    {t('incidents.signal.detectedBy')}:{' '}
                    {detectedBy
                        .map((source) => t(`incidents.signal.detectedBy.${source}`))
                        .join(' + ')}
                </p>
            )}

            {ordered.length === 0 ? (
                <p className="mt-3 text-sm text-muted-foreground">{t('incidents.signal.none')}</p>
            ) : (
                <ul className="mt-3 divide-y divide-border border border-border">
                    {ordered.map((signal) => {
                        const detail = signalDetail(signal, t);
                        return (
                            <li key={signal.code} className="flex flex-wrap items-start gap-3 bg-card p-3">
                                <Badge variant={CONFIDENCE_VARIANT[signal.confidence] || 'pending'}>
                                    {t(`incidents.signal.confidence.${signal.confidence}`)}
                                </Badge>
                                <div className="min-w-0 flex-1">
                                    <p className="text-sm text-foreground">
                                        {t(`incidents.signal.${signal.code}`)}
                                    </p>
                                    {detail && (
                                        // Hosts and URLs are machine data — pinned LTR so the
                                        // bidi algorithm cannot reorder a hostname in Arabic.
                                        <p
                                            dir="ltr"
                                            className="mt-1 break-all text-start font-mono text-[0.75rem] text-muted-foreground"
                                        >
                                            {detail}
                                        </p>
                                    )}
                                </div>
                            </li>
                        );
                    })}
                </ul>
            )}

            {score != null && threshold != null && (
                <p className="mt-2 font-mono text-[0.6875rem] text-muted-foreground">
                    {t('incidents.signal.score', { score, threshold })}
                </p>
            )}
        </section>
    );
}
