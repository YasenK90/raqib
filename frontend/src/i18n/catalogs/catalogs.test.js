import { describe, it, expect } from 'vitest';
import en from './en';
import ar from './ar';

describe('catalogs', () => {
  it('has no Arabic key absent from English', () => {
    // English is the fallback source: t() falls back ar -> en -> key. An
    // Arabic-only key can never be reached through that chain, so it is
    // always either a typo or a leftover.
    const orphans = Object.keys(ar).filter((k) => !(k in en));
    expect(orphans).toEqual([]);
  });

  it('uses only known namespaces', () => {
    // One namespace per page or per cross-cutting concern. `maintenance` and
    // `alerts` were added with the suppression work: a maintenance-window page
    // and an alert-preferences section, both peers of `domains` and `billing`.
    // Widen this list only for a real surface — nesting under an existing
    // namespace is the right answer for vocabulary that belongs to one feature.
    const allowed =
      /^(nav|common|auth|settings|domains|incidents|maintenance|alerts|groups|team|billing|invoices|dashboard|admin|notifications|empty|errors|status|apiKeys|oncall|heartbeats)\./;
    const bad = Object.keys(en).filter((k) => !allowed.test(k));
    expect(bad).toEqual([]);
  });

  it('never bakes casing into a value', () => {
    // Uppercasing is presentation, applied by CSS so [dir="rtl"] can switch
    // it off — Arabic is caseless and a shouted Latin token looks like a bug.
    // A SCREAMING value in the catalog would bypass that override entirely.
    const shouty = Object.entries(en).filter(
      ([, v]) => typeof v === 'string' && v.length > 3 && v === v.toUpperCase()
    );
    expect(shouty).toEqual([]);
  });

  it('keeps interpolation placeholders identical across locales', () => {
    // A dropped {total} renders a literal brace to the user; an invented one
    // renders nothing. Both are silent until someone sees the page.
    const placeholders = (s) => (s.match(/\{(\w+)\}/g) || []).sort().join(',');
    const mismatched = Object.keys(ar)
      .filter((k) => k in en)
      .filter((k) => placeholders(ar[k]) !== placeholders(en[k]));
    expect(mismatched).toEqual([]);
  });

  it('leaves technical tokens untranslated in Arabic', () => {
    // Operators know these in Latin and see them in certificate errors and
    // vendor dashboards. Transliterating them helps nobody.
    for (const [key, token] of [
      ['domains.sslCertificate', 'SSL'],
      ['settings.whatsappNumber', 'WhatsApp'],
      ['billing.pdfDisabled', 'PDF'],
    ]) {
      expect(ar[key], key).toContain(token);
    }
  });
});
