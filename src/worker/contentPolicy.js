'use strict';

// ============================================================================
// Content risk policy
// ----------------------------------------------------------------------------
// The detector (content.js) reports what changed. This decides whether any of it
// is worth waking somebody for.
//
// The split exists because precision is the entire value of the feature. Content
// detection that fires on legitimate change is worse than no content detection:
// people learn to dismiss the alert, and then they dismiss the real one too. So
// the rules here are deliberately conservative and deliberately simple — a weight
// per confidence level and a threshold, no model, nothing learned.
//
// Two principles do the work:
//
//   1. Drift is evidence, not an accusation. A text or DOM change can corroborate
//      a structural finding but can never trigger an alert by itself, however
//      large. A news homepage rewrites itself hourly.
//   2. Structural findings speak for themselves. A hidden link block, a redirect
//      to another host, a form posting off-site, an iframe from a host that was
//      never there — each is enough alone, because none has a benign bulk
//      explanation.
// ============================================================================

const SIGNAL_WEIGHT = Object.freeze({
    low: 1,
    medium: 3,
    high: 6
});

// One high-confidence signal reaches it; two medium signals reach it together; a
// medium plus any amount of low noise does not.
const ALERT_THRESHOLD = 6;

// Above this, the page has not merely been altered — it has been replaced.
const CRITICAL_THRESHOLD = 9;

function weightOf(confidence) {
    // An unrecognised confidence counts as the weakest, never the strongest: a
    // typo in a signal definition must not manufacture an alert.
    return SIGNAL_WEIGHT[confidence] ?? SIGNAL_WEIGHT.low;
}

/**
 * Decide what a set of content signals amounts to.
 *
 * @param {Array<{code: string, confidence: string, detail?: Object}>} signals
 * @returns {{
 *   shouldAlert: boolean,
 *   severity: 'high'|'critical'|null,
 *   score: number,
 *   threshold: number,
 *   codes: string[],
 *   highConfidence: string[],
 *   requiresRecheck: boolean,
 *   signals: Array<Object>
 * }}
 */
function assess(signals) {
    const list = Array.isArray(signals) ? signals : [];

    const score = list.reduce((total, signal) => total + weightOf(signal.confidence), 0);
    const highConfidence = list
        .filter(signal => weightOf(signal.confidence) === SIGNAL_WEIGHT.high)
        .map(signal => signal.code);

    const shouldAlert = score >= ALERT_THRESHOLD;
    const severity = !shouldAlert
        ? null
        : (score >= CRITICAL_THRESHOLD ? 'critical' : 'high');

    return {
        shouldAlert,
        severity,
        score,
        threshold: ALERT_THRESHOLD,
        codes: list.map(signal => signal.code),
        highConfidence,
        // A verdict resting entirely on medium and low signals gets a second
        // capture first, on the same reasoning as the uptime double-tap: transient
        // dynamic content is the common case, tampering is not.
        requiresRecheck: shouldAlert && highConfidence.length === 0,
        signals: list.map(({ code, confidence, detail }) => ({
            code,
            confidence,
            detail: detail || {}
        }))
    };
}

/**
 * Intersect the signals from two captures, keeping the second capture's detail.
 *
 * Anything present the first time but gone the second was dynamic content, not
 * tampering — a rotating carousel, an ad slot, a personalised block. This is the
 * mechanism that stops those from ever reaching an operator.
 */
function confirmSignals(firstPass, secondPass) {
    const stillPresent = new Set((secondPass || []).map(signal => signal.code));
    return (secondPass || []).filter(signal =>
        stillPresent.has(signal.code) &&
        (firstPass || []).some(earlier => earlier.code === signal.code)
    );
}

module.exports = {
    assess,
    confirmSignals,
    SIGNAL_WEIGHT,
    ALERT_THRESHOLD,
    CRITICAL_THRESHOLD
};
