'use strict';

// The policy layer is where precision is won or lost. These tests are mostly
// assertions about what must NOT alert — that is the hard half.

const { assess, SIGNAL_WEIGHT, ALERT_THRESHOLD } = require('../../src/worker/contentPolicy');
const { SIGNAL } = require('../../src/worker/content');

const sig = (code, confidence, detail = {}) => ({ code, confidence, detail });

describe('contentPolicy.assess — what must not alert', () => {
    it('stays quiet on no signals', () => {
        const verdict = assess([]);
        expect(verdict.shouldAlert).toBe(false);
        expect(verdict.severity).toBeNull();
    });

    it('stays quiet on a title change alone', () => {
        expect(assess([sig(SIGNAL.TITLE_CHANGED, 'low')]).shouldAlert).toBe(false);
    });

    it('stays quiet on a large text similarity drop alone', () => {
        // A news homepage rewrites itself hourly. Alerting here is how a
        // monitoring tool teaches its users to ignore it.
        const verdict = assess([sig(SIGNAL.TEXT_SIMILARITY_DROP, 'medium', { similarity: 0.08 })]);
        expect(verdict.shouldAlert).toBe(false);
    });

    it('stays quiet on text drift plus DOM drift — both are weak evidence', () => {
        const verdict = assess([
            sig(SIGNAL.TEXT_SIMILARITY_DROP, 'medium'),
            sig(SIGNAL.DOM_STRUCTURE_DRIFT, 'low')
        ]);
        expect(verdict.shouldAlert).toBe(false);
    });

    it('stays quiet on a trusted third-party script', () => {
        const verdict = assess([
            sig(SIGNAL.SCRIPT_HOST_ADDED, 'low', { trusted: true }),
            sig(SIGNAL.SCRIPT_SRC_ADDED, 'low')
        ]);
        expect(verdict.shouldAlert).toBe(false);
    });

    it('stays quiet on a routine redeploy — text, structure and a removed script', () => {
        const verdict = assess([
            sig(SIGNAL.VISIBLE_TEXT_CHANGED, 'low'),
            sig(SIGNAL.DOM_STRUCTURE_DRIFT, 'low'),
            sig(SIGNAL.SCRIPT_SRC_REMOVED, 'low'),
            sig(SIGNAL.SCRIPT_SRC_ADDED, 'low'),
            sig(SIGNAL.TITLE_CHANGED, 'low')
        ]);
        expect(verdict.shouldAlert).toBe(false);
    });
});

describe('contentPolicy.assess — what must alert', () => {
    it('alerts immediately on a hidden link block', () => {
        const verdict = assess([sig(SIGNAL.HIDDEN_LINK_BLOCK, 'high', { added: 40 })]);

        expect(verdict.shouldAlert).toBe(true);
        expect(verdict.requiresRecheck).toBe(false);
        expect(verdict.severity).toBe('high');
    });

    it('alerts immediately on a changed redirect target', () => {
        const verdict = assess([sig(SIGNAL.REDIRECT_TARGET_CHANGED, 'high')]);
        expect(verdict.shouldAlert).toBe(true);
        expect(verdict.requiresRecheck).toBe(false);
    });

    it('alerts immediately on a form action moved off-site', () => {
        const verdict = assess([sig(SIGNAL.FORM_ACTION_CHANGED, 'high', { offSite: ['evil.example'] })]);
        expect(verdict.shouldAlert).toBe(true);
        expect(verdict.requiresRecheck).toBe(false);
    });

    it('escalates to critical when a high-confidence signal is corroborated', () => {
        // Injected iframe plus wholesale DOM rewrite is a defaced page, not a tweak.
        const verdict = assess([
            sig(SIGNAL.IFRAME_INJECTED, 'high', { untrusted: ['pharma.example'] }),
            sig(SIGNAL.DOM_STRUCTURE_DRIFT, 'medium'),
            sig(SIGNAL.TEXT_SIMILARITY_DROP, 'medium')
        ]);

        expect(verdict.shouldAlert).toBe(true);
        expect(verdict.severity).toBe('critical');
        expect(verdict.requiresRecheck).toBe(false);
    });
});

describe('contentPolicy.assess — corroboration', () => {
    it('alerts on two medium signals together, and asks for a recheck first', () => {
        // Text drift alone is noise; text drift plus a new external domain is worth
        // a second look before waking anybody.
        const verdict = assess([
            sig(SIGNAL.TEXT_SIMILARITY_DROP, 'medium'),
            sig(SIGNAL.EXTERNAL_DOMAIN_ADDED, 'medium', { untrusted: ['unknown.example'] })
        ]);

        expect(verdict.shouldAlert).toBe(true);
        expect(verdict.requiresRecheck).toBe(true);
        expect(verdict.severity).toBe('high');
    });

    it('does not alert on one medium signal with only low corroboration', () => {
        const verdict = assess([
            sig(SIGNAL.EXTERNAL_DOMAIN_ADDED, 'medium'),
            sig(SIGNAL.TITLE_CHANGED, 'low'),
            sig(SIGNAL.VISIBLE_TEXT_CHANGED, 'low')
        ]);
        expect(verdict.shouldAlert).toBe(false);
    });
});

describe('contentPolicy.assess — reporting', () => {
    it('reports the score, the threshold and the signal codes it acted on', () => {
        const verdict = assess([
            sig(SIGNAL.HIDDEN_LINK_BLOCK, 'high'),
            sig(SIGNAL.TITLE_CHANGED, 'low')
        ]);

        expect(verdict.score).toBe(SIGNAL_WEIGHT.high + SIGNAL_WEIGHT.low);
        expect(verdict.threshold).toBe(ALERT_THRESHOLD);
        expect(verdict.codes).toEqual([SIGNAL.HIDDEN_LINK_BLOCK, SIGNAL.TITLE_CHANGED]);
        expect(verdict.highConfidence).toEqual([SIGNAL.HIDDEN_LINK_BLOCK]);
    });

    it('treats an unrecognised confidence as the weakest, never the strongest', () => {
        const verdict = assess([sig(SIGNAL.HIDDEN_LINK_BLOCK, 'catastrophic')]);
        expect(verdict.shouldAlert).toBe(false);
    });

    it('produces a details payload suitable for incident_logs.details.signals', () => {
        const signals = [sig(SIGNAL.IFRAME_INJECTED, 'high', { hosts: ['x.example'] })];
        const verdict = assess(signals);

        expect(verdict.signals).toEqual([
            { code: SIGNAL.IFRAME_INJECTED, confidence: 'high', detail: { hosts: ['x.example'] } }
        ]);
    });
});

describe('contentPolicy.assess — recheck confirmation', () => {
    it('keeps only signals that survived the second capture', () => {
        const { confirmSignals } = require('../../src/worker/contentPolicy');

        const first = [
            sig(SIGNAL.TEXT_SIMILARITY_DROP, 'medium'),
            sig(SIGNAL.EXTERNAL_DOMAIN_ADDED, 'medium', { untrusted: ['unknown.example'] })
        ];
        // Second look: the text settled (a carousel), the new domain is still there.
        const second = [sig(SIGNAL.EXTERNAL_DOMAIN_ADDED, 'medium', { untrusted: ['unknown.example'] })];

        const confirmed = confirmSignals(first, second);
        expect(confirmed.map(s => s.code)).toEqual([SIGNAL.EXTERNAL_DOMAIN_ADDED]);
        // And that alone is no longer enough to alert.
        expect(assess(confirmed).shouldAlert).toBe(false);
    });

    it('confirms everything when the second capture agrees', () => {
        const signals = [
            sig(SIGNAL.TEXT_SIMILARITY_DROP, 'medium'),
            sig(SIGNAL.EXTERNAL_DOMAIN_ADDED, 'medium')
        ];
        expect(confirmSignalsHelper(signals)).toHaveLength(2);
    });
});

function confirmSignalsHelper(signals) {
    const { confirmSignals } = require('../../src/worker/contentPolicy');
    return confirmSignals(signals, signals);
}
