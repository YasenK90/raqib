'use strict';

// ============================================================================
// Shared text-alert composer
// ----------------------------------------------------------------------------
// WhatsApp (text branch), Slack and Telegram all render from this one composer,
// so what is pinned here is the shared contract: the same fields the email
// carries, the workspace's language, LTR isolates around machine-readable
// values in Arabic, and a bold/plain switch — WhatsApp's markdown dialect is
// not Slack's or Telegram's, and a wrong parse_mode garbles the alert.
// ============================================================================

const { composeIncidentText, composeRecoveryText } = require('../../src/alerts/textAlert');

const INCIDENT = { type: 'downtime', severity: 'high', details: { status_code: 503 } };

describe('composeIncidentText', () => {
    it('renders the email-equivalent fields in English, bold by default', () => {
        const body = composeIncidentText({
            locale: 'en',
            domainUrl: 'https://acme.example/',
            incident: INCIDENT,
            workspaceName: 'Acme',
        });

        expect(body).toContain('MONITORING ALERT');
        expect(body).toContain('*Domain:* https://acme.example/');
        expect(body).toContain('*Type:* Downtime');
        expect(body).toContain('*Severity:* High');
        expect(body).toContain('*Details:* Status code: 503');
        expect(body).not.toContain('alerts.text.');
    });

    it('renders Arabic with LTR isolates around the URL', () => {
        const body = composeIncidentText({
            locale: 'ar',
            domainUrl: 'https://acme.example/a',
            incident: INCIDENT,
            workspaceName: 'أكمل',
        });

        expect(body).toContain('تنبيه مراقبة');
        expect(body).toContain('⁦https://acme.example/a⁩');
        expect(body).not.toContain('MONITORING ALERT');
    });

    it('omits the detail row when the incident carries none', () => {
        const body = composeIncidentText({
            locale: 'en',
            domainUrl: 'https://acme.example/',
            incident: { type: 'ssl_warning', severity: 'medium', details: {} },
            workspaceName: 'Acme',
        });

        expect(body).not.toContain('*Details:*');
        expect(body).toContain('SSL');
    });

    it('drops the asterisks in plain mode', () => {
        const body = composeIncidentText({
            locale: 'en',
            domainUrl: 'https://acme.example/',
            incident: INCIDENT,
            workspaceName: 'Acme',
            bold: false,
        });

        expect(body).not.toContain('*');
        expect(body).toContain('Domain: https://acme.example/');
    });

    it('degrades an unknown type to readable text, never a raw key', () => {
        const body = composeIncidentText({
            locale: 'en',
            domainUrl: 'https://acme.example/',
            incident: { type: 'carrier_pigeon', severity: 'high', details: {} },
            workspaceName: 'Acme',
        });

        expect(body).toContain('carrier pigeon');
        expect(body).not.toContain('alerts.');
    });
});

describe('composeRecoveryText', () => {
    it('is a receipt in the workspace language', () => {
        const en = composeRecoveryText({
            locale: 'en', domainUrl: 'https://acme.example/', incident: INCIDENT,
        });
        expect(en).toContain('Recovered');
        expect(en).toContain('Downtime: https://acme.example/');

        const ar = composeRecoveryText({
            locale: 'ar', domainUrl: 'https://acme.example/', incident: INCIDENT,
        });
        expect(ar).toContain('تم الاستعادة');
    });
});
