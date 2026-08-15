'use strict';

// The detector's whole job is to turn two page observations into named, neutral
// findings. It must never conclude "malicious" — that is contentPolicy's call —
// so these tests assert signal codes and confidence, never a verdict.
//
// Fixtures are plain objects rather than HTML strings because extraction happens
// in the browser (see src/worker/puppeteer.js): the live page is the only place
// computed style and geometry exist, which the hidden-link signal needs.

const { fingerprint, compare, FINGERPRINT_VERSION, SIGNAL } = require('../../src/worker/content');

/** A plausible small marketing site, as the browser would report it. */
function baseObservation(overrides = {}) {
    return {
        title: 'Acme Corp — Industrial Fittings',
        text: 'Acme Corp Industrial Fittings since 1974. Our catalogue covers flanges, valves and couplings for heavy industry. Contact sales on 800 555 0100 or visit our Dubai office.',
        tags: ['html', 'head', 'title', 'body', 'header', 'nav', 'a', 'a', 'a', 'main', 'h1', 'p', 'section', 'p', 'footer', 'p'],
        scripts: ['https://acme.example/static/app.js', 'https://www.googletagmanager.com/gtag/js?id=G-123'],
        iframes: [],
        links: ['https://acme.example/about', 'https://acme.example/contact', 'https://partner.example/catalogue'],
        hiddenLinks: [],
        forms: [{ action: 'https://acme.example/subscribe', method: 'post' }],
        canonical: 'https://acme.example/',
        robots: 'index,follow',
        finalUrl: 'https://acme.example/',
        ...overrides
    };
}

const codesOf = (signals) => signals.map(s => s.code);
const find = (signals, code) => signals.find(s => s.code === code);

describe('content.fingerprint', () => {
    it('produces a versioned document', () => {
        const fp = fingerprint(baseObservation());

        expect(fp.version).toBe(FINGERPRINT_VERSION);
        expect(fp.capturedAt).toEqual(expect.any(String));
        expect(fp.title).toBe('Acme Corp — Industrial Fittings');
        expect(fp.textHash).toEqual(expect.any(String));
        expect(fp.structureHash).toEqual(expect.any(String));
        expect(fp.textLength).toBeGreaterThan(0);
    });

    it('is deterministic — the same observation hashes identically', () => {
        const a = fingerprint(baseObservation());
        const b = fingerprint(baseObservation());

        expect(a.textHash).toBe(b.textHash);
        expect(a.structureHash).toBe(b.structureHash);
        expect(a.scriptHostHash).toBe(b.scriptHostHash);
    });

    it('ignores whitespace-only differences in text', () => {
        const spaced = baseObservation({
            text: baseObservation().text.replace(/ /g, '   ') + '\n\n\t'
        });
        expect(fingerprint(spaced).textHash).toBe(fingerprint(baseObservation()).textHash);
    });

    it('ignores host ordering for scripts', () => {
        const reordered = baseObservation({
            scripts: [...baseObservation().scripts].reverse()
        });
        expect(fingerprint(reordered).scriptHostHash).toBe(fingerprint(baseObservation()).scriptHostHash);
    });

    it('masks cache-busting identifiers so a rebuild is not a change', () => {
        const rebuilt = baseObservation({
            scripts: ['https://acme.example/static/app.js?v=9f2c1b8e4d5a', 'https://www.googletagmanager.com/gtag/js?id=G-123']
        });
        // Same host, same path — only the cache-buster moved.
        expect(fingerprint(rebuilt).scriptSrcHash).toBe(fingerprint(baseObservation()).scriptSrcHash);
    });

    it('masks session ids and timestamps in text', () => {
        const withToken = baseObservation({
            text: baseObservation().text + ' Session 3f9a2b7c-1d4e-4f88-9a0b-2c3d4e5f6071 at 2026-08-15T09:31:22Z'
        });
        const withOtherToken = baseObservation({
            text: baseObservation().text + ' Session 88bbccdd-2e5f-4a99-8b1c-3d4e5f607182 at 2026-08-15T11:02:04Z'
        });
        expect(fingerprint(withToken).textHash).toBe(fingerprint(withOtherToken).textHash);
    });

    it('does not normalise away injected content', () => {
        const defaced = baseObservation({ text: baseObservation().text + ' Hacked by nobody' });
        expect(fingerprint(defaced).textHash).not.toBe(fingerprint(baseObservation()).textHash);
    });

    it('records external link and hidden link counts, and normalises hosts', () => {
        const fp = fingerprint(baseObservation());

        expect(fp.externalLinkCount).toBe(1);       // partner.example only
        expect(fp.hiddenLinkCount).toBe(0);
        expect(fp.scriptHosts).toContain('googletagmanager.com');   // www. stripped
        expect(fp.scriptHosts).toContain('acme.example');
    });
});

describe('content.compare — scenario 1: tiny text replacement', () => {
    it('reports minor text drift, and nothing high-confidence', () => {
        const before = fingerprint(baseObservation());
        const after = fingerprint(baseObservation({
            text: baseObservation().text.replace('800 555 0100', '800 555 0199')
        }));

        const signals = compare(before, after);

        expect(codesOf(signals)).toContain(SIGNAL.VISIBLE_TEXT_CHANGED);
        expect(codesOf(signals)).not.toContain(SIGNAL.TEXT_SIMILARITY_DROP);
        expect(signals.every(s => s.confidence !== 'high')).toBe(true);
    });
});

describe('content.compare — scenario 2: hidden SEO link block', () => {
    it('reports hidden_link_block at high confidence', () => {
        const before = fingerprint(baseObservation());
        const after = fingerprint(baseObservation({
            hiddenLinks: Array.from({ length: 40 }, (_, i) => `https://spam-casino.example/page-${i}`),
            links: [
                ...baseObservation().links,
                ...Array.from({ length: 40 }, (_, i) => `https://spam-casino.example/page-${i}`)
            ]
        }));

        const signals = compare(before, after);

        expect(codesOf(signals)).toContain(SIGNAL.HIDDEN_LINK_BLOCK);
        expect(find(signals, SIGNAL.HIDDEN_LINK_BLOCK).confidence).toBe('high');
    });

    it('does not fire on one or two incidentally hidden links', () => {
        // A collapsed nav or a skip link is not a spam block.
        const before = fingerprint(baseObservation());
        const after = fingerprint(baseObservation({
            hiddenLinks: ['https://acme.example/skip-nav', 'https://acme.example/print']
        }));

        expect(codesOf(compare(before, after))).not.toContain(SIGNAL.HIDDEN_LINK_BLOCK);
    });
});

describe('content.compare — scenario 3: new external script host', () => {
    it('reports script_host_added and names the host', () => {
        const before = fingerprint(baseObservation());
        const after = fingerprint(baseObservation({
            scripts: [...baseObservation().scripts, 'https://coin-hive.example/miner.min.js']
        }));

        const signals = compare(before, after);
        const signal = find(signals, SIGNAL.SCRIPT_HOST_ADDED);

        expect(signal).toBeDefined();
        expect(signal.detail.hosts).toEqual(['coin-hive.example']);
        // Untrusted, so it must at least be worth corroborating.
        expect(['medium', 'high']).toContain(signal.confidence);
    });

    it('reports a removed script src separately and quietly', () => {
        const before = fingerprint(baseObservation());
        const after = fingerprint(baseObservation({
            scripts: ['https://acme.example/static/app.js']
        }));

        const signals = compare(before, after);
        expect(codesOf(signals)).toContain(SIGNAL.SCRIPT_SRC_REMOVED);
        expect(find(signals, SIGNAL.SCRIPT_SRC_REMOVED).confidence).toBe('low');
    });
});

describe('content.compare — scenario 4: injected iframe', () => {
    it('reports iframe_injected at high confidence for a new external host', () => {
        const before = fingerprint(baseObservation());
        const after = fingerprint(baseObservation({
            iframes: ['https://pharma-ads.example/promo.html']
        }));

        const signals = compare(before, after);
        const signal = find(signals, SIGNAL.IFRAME_INJECTED);

        expect(signal).toBeDefined();
        expect(signal.confidence).toBe('high');
        expect(signal.detail.hosts).toEqual(['pharma-ads.example']);
    });

    it('reports a same-host iframe as a lesser signal', () => {
        const before = fingerprint(baseObservation());
        const after = fingerprint(baseObservation({
            iframes: ['https://acme.example/embed/map.html']
        }));

        const signals = compare(before, after);
        expect(codesOf(signals)).toContain(SIGNAL.IFRAME_SRC_ADDED);
        expect(codesOf(signals)).not.toContain(SIGNAL.IFRAME_INJECTED);
    });
});

describe('content.compare — scenario 5: legitimate news-page text drift', () => {
    it('reports a similarity drop but nothing high-confidence', () => {
        const newsBefore = fingerprint(baseObservation({
            title: 'The Daily Wire — Front Page',
            text: 'Cabinet approves budget. Rain expected through Thursday. Local team wins final. Markets close higher on energy gains. Interview with the new transport minister.',
            forms: [],
            scripts: ['https://daily.example/app.js']
        }));
        const newsAfter = fingerprint(baseObservation({
            title: 'The Daily Wire — Front Page',
            text: 'Parliament debates housing bill. Heatwave warning issued for the weekend. Champion retires after twenty years. Currency steadies against the dollar. Profile of the incoming central bank governor.',
            forms: [],
            scripts: ['https://daily.example/app.js']
        }));

        const signals = compare(newsBefore, newsAfter);

        expect(codesOf(signals)).toContain(SIGNAL.TEXT_SIMILARITY_DROP);
        // Text alone is never allowed to be high-confidence — this is the whole
        // precision policy in one assertion.
        expect(signals.every(s => s.confidence !== 'high')).toBe(true);
    });
});

describe('content.compare — scenario 6: legitimate trusted third party', () => {
    it('treats a known analytics host as low confidence', () => {
        const before = fingerprint(baseObservation());
        const after = fingerprint(baseObservation({
            scripts: [...baseObservation().scripts, 'https://www.google-analytics.com/analytics.js']
        }));

        const signals = compare(before, after);
        const signal = find(signals, SIGNAL.SCRIPT_HOST_ADDED);

        expect(signal).toBeDefined();
        expect(signal.confidence).toBe('low');
        expect(signal.detail.trusted).toBe(true);
    });

    it('honours CONTENT_TRUSTED_HOSTS for a customer-specific CDN', () => {
        const before = fingerprint(baseObservation());
        const after = fingerprint(baseObservation({
            scripts: [...baseObservation().scripts, 'https://cdn.acme-partner.example/widget.js']
        }));

        const signals = compare(before, after, { trustedHosts: ['cdn.acme-partner.example'] });
        expect(find(signals, SIGNAL.SCRIPT_HOST_ADDED).confidence).toBe('low');
    });
});

describe('content.compare — scenario 7: redirect target changed', () => {
    it('reports redirect_target_changed at high confidence', () => {
        const before = fingerprint(baseObservation());
        const after = fingerprint(baseObservation({ finalUrl: 'https://pharma-ads.example/landing' }));

        const signals = compare(before, after);
        const signal = find(signals, SIGNAL.REDIRECT_TARGET_CHANGED);

        expect(signal).toBeDefined();
        expect(signal.confidence).toBe('high');
        expect(signal.detail.to).toBe('pharma-ads.example');
    });

    it('ignores a path or tracking-parameter change on the same host', () => {
        const before = fingerprint(baseObservation());
        const after = fingerprint(baseObservation({ finalUrl: 'https://acme.example/?utm_source=newsletter' }));

        expect(codesOf(compare(before, after))).not.toContain(SIGNAL.REDIRECT_TARGET_CHANGED);
    });
});

describe('content.compare — scenario 8: form action moved off-site', () => {
    it('reports form_action_changed at high confidence when the action leaves the site', () => {
        const before = fingerprint(baseObservation());
        const after = fingerprint(baseObservation({
            forms: [{ action: 'https://credential-harvest.example/collect', method: 'post' }]
        }));

        const signals = compare(before, after);
        const signal = find(signals, SIGNAL.FORM_ACTION_CHANGED);

        expect(signal).toBeDefined();
        expect(signal.confidence).toBe('high');
        expect(signal.detail.hosts).toContain('credential-harvest.example');
    });

    it('treats a same-site form action change as a lesser signal', () => {
        const before = fingerprint(baseObservation());
        const after = fingerprint(baseObservation({
            forms: [{ action: 'https://acme.example/newsletter', method: 'post' }]
        }));

        const signal = find(compare(before, after), SIGNAL.FORM_ACTION_CHANGED);
        expect(signal.confidence).not.toBe('high');
    });
});

describe('content.compare — informational signals', () => {
    it('reports a title change on its own at low confidence', () => {
        const before = fingerprint(baseObservation());
        const after = fingerprint(baseObservation({ title: 'Acme Corp — Fittings & Valves' }));

        const signals = compare(before, after);
        expect(find(signals, SIGNAL.TITLE_CHANGED).confidence).toBe('low');
    });

    it('reports canonical and robots changes', () => {
        const before = fingerprint(baseObservation());
        const after = fingerprint(baseObservation({
            canonical: 'https://spam-casino.example/',
            robots: 'noindex,nofollow'
        }));

        const codes = codesOf(compare(before, after));
        expect(codes).toContain(SIGNAL.CANONICAL_CHANGED);
        expect(codes).toContain(SIGNAL.META_ROBOTS_CHANGED);
    });

    it('reports structural drift when the tag skeleton shifts substantially', () => {
        const before = fingerprint(baseObservation());
        const after = fingerprint(baseObservation({
            tags: [...baseObservation().tags, ...Array.from({ length: 60 }, () => 'div')]
        }));

        expect(codesOf(compare(before, after))).toContain(SIGNAL.DOM_STRUCTURE_DRIFT);
    });

    it('reports a new external domain anywhere on the page', () => {
        const before = fingerprint(baseObservation());
        const after = fingerprint(baseObservation({
            links: [...baseObservation().links, 'https://unknown-affiliate.example/ref']
        }));

        const signal = find(compare(before, after), SIGNAL.EXTERNAL_DOMAIN_ADDED);
        expect(signal).toBeDefined();
        expect(signal.detail.hosts).toContain('unknown-affiliate.example');
    });

    it('returns no signals for an unchanged page', () => {
        const fp = fingerprint(baseObservation());
        expect(compare(fp, fingerprint(baseObservation()))).toEqual([]);
    });
});

describe('content.compare — version handling', () => {
    it('emits no signals against a fingerprint it does not understand', () => {
        // Better to re-baseline than to emit garbage from a stale document shape.
        const stale = { ...fingerprint(baseObservation()), version: 0 };
        expect(compare(stale, fingerprint(baseObservation({ title: 'Different' })))).toEqual([]);
    });

    it('emits no signals when there is no baseline yet', () => {
        expect(compare(null, fingerprint(baseObservation()))).toEqual([]);
    });
});
