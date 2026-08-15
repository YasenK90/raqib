import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { LocaleProvider } from '../../contexts/LocaleContext';
import { SignalList } from './SignalList';
import { IncidentEvidence } from './IncidentEvidence';
import { IncidentTimeline } from './IncidentTimeline';
import { incidentSummary, detectedBy } from '../../lib/incidentSummary';
import en from '../../i18n/catalogs/en';

// The regression these pin down: before content detection existed, a defacement
// incident always rendered "Visual variance: X%". Once the content detector could
// raise a defacement on its own, that line reported a sub-threshold variance
// figure as the reason for a critical incident — naming a detector that had not
// fired.

const t = (key, params) => {
    let out = en[key] ?? key;
    for (const [k, v] of Object.entries(params || {})) out = out.replaceAll(`{${k}}`, v);
    return out;
};

const wrap = (ui) => render(<LocaleProvider>{ui}</LocaleProvider>);

const contentOnlyIncident = {
    id: 'inc_1',
    type: 'defacement',
    severity: 'high',
    status: 'open',
    created_at: '2026-08-15T09:00:00.000Z',
    last_seen_at: '2026-08-15T09:30:00.000Z',
    occurrence_count: 4,
    screenshot_url: 'https://signed.test/incident.png',
    details: {
        // The visual hash did NOT fire — variance is well under the threshold.
        variance: 3.2,
        threshold: 40,
        detected_by: ['content'],
        signal_score: 6,
        signal_threshold: 6,
        signals: [
            { code: 'hidden_link_block', confidence: 'high', detail: { added: 40, total: 40 } },
            { code: 'text_similarity_drop', confidence: 'low', detail: { similarity: 0.72 } },
        ],
    },
};

const visualIncident = {
    id: 'inc_2',
    type: 'defacement',
    severity: 'critical',
    status: 'open',
    created_at: '2026-08-15T09:00:00.000Z',
    details: { variance: 61.4, threshold: 40, detected_by: ['visual_hash'], signals: [] },
};

describe('incidentSummary', () => {
    it('does not claim visual variance for a content-only detection', () => {
        const summary = incidentSummary(contentOnlyIncident, t);

        expect(summary).not.toMatch(/variance/i);
        expect(summary).not.toContain('3.2');
        // It leads with the strongest signal instead.
        expect(summary).toBe(en['incidents.signal.hidden_link_block']);
    });

    it('reports variance when the visual hash actually fired', () => {
        expect(incidentSummary(visualIncident, t)).toContain('61.4');
    });

    it('treats a legacy defacement with no detected_by as visual', () => {
        // Incidents recorded before content detection existed have no such field
        // and were all visual.
        const legacy = { type: 'defacement', details: { variance: 55 } };
        expect(incidentSummary(legacy, t)).toContain('55.0');
        expect(detectedBy(legacy)).toEqual(['visual_hash']);
    });

    it('summarises downtime by status code, and a timeout when there is none', () => {
        expect(incidentSummary({ type: 'downtime', details: { status_code: 503 } }, t)).toContain('503');
        expect(incidentSummary({ type: 'downtime', details: {} }, t))
            .toContain(en['incidents.timeout']);
    });

    it('falls back to a plain statement when a content incident has no signals', () => {
        const bare = { type: 'defacement', details: { detected_by: ['content'], signals: [] } };
        expect(incidentSummary(bare, t)).toBe(en['incidents.signal.none']);
    });
});

describe('SignalList', () => {
    it('renders every signal, strongest first, with its confidence', () => {
        wrap(
            <SignalList
                signals={contentOnlyIncident.details.signals}
                detectedBy={['content']}
                score={6}
                threshold={6}
            />
        );

        expect(screen.getByText(en['incidents.signal.hidden_link_block'])).toBeInTheDocument();
        expect(screen.getByText(en['incidents.signal.text_similarity_drop'])).toBeInTheDocument();
        expect(screen.getByText(en['incidents.signal.confidence.high'])).toBeInTheDocument();
        expect(screen.getByText(en['incidents.signal.confidence.low'])).toBeInTheDocument();
    });

    it('names which detector fired', () => {
        wrap(<SignalList signals={[]} detectedBy={['visual_hash', 'content']} />);
        const line = screen.getByText(/Screenshot comparison/);
        expect(line.textContent).toContain('Page content');
    });

    it('shows the untrusted hosts rather than a generic host list', () => {
        wrap(
            <SignalList
                signals={[{
                    code: 'script_host_added',
                    confidence: 'high',
                    detail: { hosts: ['a.example', 'coin.example'], untrusted: ['coin.example'] },
                }]}
            />
        );
        expect(screen.getByText(/coin\.example/)).toBeInTheDocument();
    });

    it('says a recognised third party is expected', () => {
        wrap(
            <SignalList
                signals={[{ code: 'script_host_added', confidence: 'low', detail: { trusted: true, hosts: ['google-analytics.com'] } }]}
            />
        );
        expect(screen.getByText(en['incidents.signal.detail.trusted'])).toBeInTheDocument();
    });

    it('renders nothing at all when there is no content signal and no detector', () => {
        const { container } = wrap(<SignalList signals={[]} detectedBy={[]} />);
        expect(container).toBeEmptyDOMElement();
    });
});

describe('IncidentEvidence', () => {
    it('shows the baseline beside the capture taken at detection', () => {
        wrap(
            <IncidentEvidence
                incident={contentOnlyIncident}
                baselineUrl="https://signed.test/baseline.png"
            />
        );

        const images = screen.getAllByRole('img');
        expect(images).toHaveLength(2);
        expect(images.map((i) => i.getAttribute('src'))).toEqual([
            'https://signed.test/baseline.png',
            'https://signed.test/incident.png',
        ]);
    });

    it('states that a screenshot is missing rather than rendering a blank space', () => {
        // A blank region is indistinguishable from "no screenshot was expected",
        // which is how the storage bug survived.
        wrap(<IncidentEvidence incident={{ ...contentOnlyIncident, screenshot_url: null }} baselineUrl={null} />);

        expect(screen.getByText(en['incidents.evidence.noBaseline'])).toBeInTheDocument();
        expect(screen.getByText(en['incidents.evidence.noCapture'])).toBeInTheDocument();
    });

    it('surfaces a failed upload', () => {
        wrap(
            <IncidentEvidence
                incident={{
                    ...contentOnlyIncident,
                    screenshot_url: null,
                    details: { ...contentOnlyIncident.details, evidence_error: 'Bucket not found' },
                }}
            />
        );
        expect(screen.getByText(en['incidents.evidenceUnavailable'])).toBeInTheDocument();
    });

    it('renders no comparison for a downtime incident — there was nothing to photograph', () => {
        const { container } = wrap(
            <IncidentEvidence incident={{ type: 'downtime', details: {} }} baselineUrl="x" />
        );
        expect(container).toBeEmptyDOMElement();
    });
});

describe('IncidentTimeline', () => {
    it('shows detection, last seen with the occurrence count, and nothing it lacks', () => {
        wrap(<IncidentTimeline incident={contentOnlyIncident} />);

        expect(screen.getByText(en['incidents.timeline.detected'])).toBeInTheDocument();
        expect(screen.getByText(en['incidents.timeline.lastSeen'])).toBeInTheDocument();
        expect(screen.getByText(/Seen 4 times/)).toBeInTheDocument();
        // Not acknowledged and not resolved, so neither line appears.
        expect(screen.queryByText(en['incidents.timeline.acknowledged'])).toBeNull();
        expect(screen.queryByText(en['incidents.timeline.resolved'])).toBeNull();
    });

    it('explains how a resolved incident was closed', () => {
        wrap(
            <IncidentTimeline
                incident={{
                    ...contentOnlyIncident,
                    status: 'resolved',
                    resolved_at: '2026-08-15T10:00:00.000Z',
                    resolution: 'false_positive',
                }}
            />
        );
        expect(screen.getByText(en['incidents.timeline.resolvedFalsePositive'])).toBeInTheDocument();
    });

    it('omits last seen when it equals detection — repeating it is noise', () => {
        wrap(
            <IncidentTimeline
                incident={{
                    ...contentOnlyIncident,
                    last_seen_at: contentOnlyIncident.created_at,
                    occurrence_count: 1,
                }}
            />
        );
        expect(screen.queryByText(en['incidents.timeline.lastSeen'])).toBeNull();
    });
});
