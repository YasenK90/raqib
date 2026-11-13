import React from 'react';
import { useLocale } from '../../contexts/LocaleContext';
import { formatDateTime } from '../../lib/format';
import { Kicker } from '@/components/ui/kicker';

// The lifecycle state, as a sequence rather than a set of badges.
//
// Repeat detections now fold into one incident instead of inserting a new row per
// check, which is correct but costs the operator something: a wall of 288 rows at
// least made "still down" obvious. The occurrence count and last-seen time are what
// replace it, so they belong on the timeline rather than buried in a header.

const RESOLUTION_EXPLANATION = {
    recovered: 'incidents.timeline.resolvedAuto',
    accepted: 'incidents.timeline.resolvedAccepted',
    false_positive: 'incidents.timeline.resolvedFalsePositive',
};

function Entry({ label, value, note }) {
    if (!value) return null;

    return (
        <li className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <span className="font-mono text-[0.6875rem] uppercase tracking-(--tracking-badge) text-muted-foreground">
                {label}
            </span>
            {/* Timestamps are machine data — pinned LTR so Arabic does not reorder
                the digits against the surrounding text. */}
            <span dir="ltr" className="font-mono text-[0.75rem] text-foreground">
                {value}
            </span>
            {note && <span className="text-[0.8rem] text-muted-foreground">{note}</span>}
        </li>
    );
}

export function IncidentTimeline({ incident }) {
    const { t, locale } = useLocale();
    if (!incident) return null;

    const format = (iso) => (iso ? formatDateTime(iso, locale) : null);

    // Only worth showing once it differs from detection — otherwise it is noise
    // repeating the line above it.
    const lastSeen =
        incident.last_seen_at && incident.last_seen_at !== incident.created_at
            ? format(incident.last_seen_at)
            : null;

    const resolutionNote = incident.resolution
        ? t(RESOLUTION_EXPLANATION[incident.resolution] ?? 'incidents.timeline.resolved')
        : null;

    return (
        <section className="space-y-2 pt-1">
            <Kicker>{t('incidents.timeline.heading')}</Kicker>

            <ul className="space-y-1.5">
                <Entry label={t('incidents.timeline.detected')} value={format(incident.created_at)} />
                <Entry
                    label={t('incidents.timeline.lastSeen')}
                    value={lastSeen}
                    note={
                        incident.occurrence_count > 1
                            ? t('incidents.timeline.stillSeen', { count: incident.occurrence_count })
                            : null
                    }
                />
                <Entry
                    label={t('incidents.timeline.acknowledged')}
                    value={format(incident.acknowledged_at)}
                />
                <Entry
                    label={t('incidents.timeline.resolved')}
                    value={format(incident.resolved_at)}
                    note={resolutionNote}
                />
            </ul>
        </section>
    );
}
