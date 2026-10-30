'use strict';

/**
 * Alert localisation tests.
 *
 * The promise being kept: Settings exposes a workspace "notification language",
 * and until now nothing on the alert path read it — every email, WhatsApp
 * caption and PDF went out in English regardless. These pin the contract that
 * alerts follow `workspace.locale`, not the locale of whoever happened to
 * trigger the check, because they land in a shared inbox or on one phone number.
 */

const mockSendMail = jest.fn().mockResolvedValue({ messageId: 'x' });

jest.mock('nodemailer', () => ({
    createTransport: () => ({ sendMail: (...a) => mockSendMail(...a) }),
}));

const mockSingle = jest.fn();
jest.mock('../../src/config/supabase', () => ({
    supabaseAdmin: {
        from: () => ({
            select: () => ({ eq: () => ({ single: () => mockSingle() }) }),
        }),
    },
}));

const mockAxiosPost = jest.fn().mockResolvedValue({ data: { id: 'media_1' } });
jest.mock('axios', () => ({ post: (...a) => mockAxiosPost(...a) }));

const { sendIncidentEmail, getWorkspaceEmail } = require('../../src/alerts/incidentEmail');
const { sendDefacementAlert, sendTextIncidentAlert } = require('../../src/alerts/whatsapp');

const DOMAIN = { domainId: 'dom_1', url: 'https://example.com/login' };
const INCIDENT = {
    type: 'downtime',
    severity: 'high',
    details: { status_code: 503 },
    screenshot_url: null,
};

beforeEach(() => {
    jest.clearAllMocks();
    mockSendMail.mockResolvedValue({ messageId: 'x' });
    mockAxiosPost.mockResolvedValue({ data: { id: 'media_1' } });
});

describe('incident email localisation', () => {
    const ws = (locale) => ({ id: 'ws_1', name: 'Acme', email: 'ops@acme.test', locale });

    it('renders English for an English workspace', async () => {
        await sendIncidentEmail(ws('en'), DOMAIN, INCIDENT);

        const mail = mockSendMail.mock.calls[0][0];
        expect(mail.subject).toContain('Downtime');
        expect(mail.subject).toContain('High');
        expect(mail.html).toContain('Incident detected');
        expect(mail.html).toContain('lang="en"');
        expect(mail.html).toContain('dir="ltr"');
    });

    it('renders Arabic for an Arabic workspace', async () => {
        await sendIncidentEmail(ws('ar'), DOMAIN, INCIDENT);

        const mail = mockSendMail.mock.calls[0][0];
        expect(mail.subject).toContain('توقف');
        expect(mail.html).toContain('تم رصد حادث');
        // Direction has to be declared, or an RTL body renders left-aligned with
        // punctuation stranded on the wrong end.
        expect(mail.html).toContain('lang="ar"');
        expect(mail.html).toContain('dir="rtl"');
        expect(mail.html).toContain('align="right"');
        expect(mail.html).not.toContain('Incident detected');
    });

    it('falls back to English when the workspace has no locale set', async () => {
        await sendIncidentEmail(ws(undefined), DOMAIN, INCIDENT);
        expect(mockSendMail.mock.calls[0][0].html).toContain('Incident detected');
    });

    it('isolates the URL and timestamp from RTL reordering', async () => {
        await sendIncidentEmail(ws('ar'), DOMAIN, INCIDENT);

        const html = mockSendMail.mock.calls[0][0].html;
        // Without an isolate, "example.com/login" has its parts transposed when
        // embedded in Arabic text — the reader sees a different hostname.
        expect(html).toMatch(/dir="ltr"[^>]*unicode-bidi:isolate/);
        expect(html).toContain(DOMAIN.url);
    });

    it('localises the type and severity labels, not just the chrome', async () => {
        await sendIncidentEmail(ws('ar'), { ...DOMAIN }, {
            ...INCIDENT,
            type: 'defacement',
            severity: 'critical',
            details: { variance: 62.5 },
        });

        const html = mockSendMail.mock.calls[0][0].html;
        expect(html).toContain('تشويه');
        expect(html).toContain('حرج');
        expect(html).toContain('62.5');
    });

    it('keeps an unknown incident type readable instead of leaking a key', async () => {
        await sendIncidentEmail(ws('ar'), DOMAIN, { ...INCIDENT, type: 'dns_hijack' });
        const html = mockSendMail.mock.calls[0][0].html;
        expect(html).toContain('dns hijack');
        expect(html).not.toContain('alerts.type.');
    });

    it('skips silently when the workspace has no email', async () => {
        await sendIncidentEmail({ id: 'ws_1', name: 'Acme', locale: 'ar' }, DOMAIN, INCIDENT);
        expect(mockSendMail).not.toHaveBeenCalled();
    });
});

describe('getWorkspaceEmail', () => {
    it('selects locale — without it every alert silently reverts to English', async () => {
        mockSingle.mockResolvedValue({
            data: { id: 'ws_1', name: 'Acme', email: 'ops@acme.test', locale: 'ar' },
            error: null,
        });

        await expect(getWorkspaceEmail('ws_1')).resolves.toMatchObject({ locale: 'ar' });
    });
});

describe('WhatsApp alert localisation', () => {
    const OLD_ENV = { ...process.env };
    beforeAll(() => {
        process.env.WHATSAPP_PHONE_NUMBER_ID = '123';
        process.env.WHATSAPP_ACCESS_TOKEN = 'tok';
    });
    afterAll(() => { process.env = OLD_ENV; });

    function caption() {
        // Two posts happen: media upload, then the message. The caption is on
        // the second.
        const messageCall = mockAxiosPost.mock.calls.find(([url]) => url.endsWith('/messages'));
        return messageCall?.[1]?.image?.caption || '';
    }

    it('renders an Arabic caption for an Arabic workspace', async () => {
        mockSingle.mockResolvedValue({
            data: { whatsapp_number: '+971500000000', name: 'Acme', locale: 'ar' },
            error: null,
        });

        await sendDefacementAlert({ workspace_id: 'ws_1', url: 'https://example.com' }, 41.2, Buffer.from('png'));

        expect(caption()).toContain('تنبيه تشويه');
        expect(caption()).not.toContain('DEFACEMENT ALERT');
    });

    it('wraps machine-readable values in LTR isolates under Arabic', async () => {
        mockSingle.mockResolvedValue({
            data: { whatsapp_number: '+971500000000', name: 'Acme', locale: 'ar' },
            error: null,
        });

        await sendDefacementAlert({ workspace_id: 'ws_1', url: 'https://example.com/a' }, 41.2, Buffer.from('png'));

        // U+2066 LEFT-TO-RIGHT ISOLATE … U+2069 POP DIRECTIONAL ISOLATE
        expect(caption()).toContain('⁦https://example.com/a⁩');
        expect(caption()).toContain('⁦41.2%⁩');
    });

    it('renders an English caption without isolates', async () => {
        mockSingle.mockResolvedValue({
            data: { whatsapp_number: '+971500000000', name: 'Acme', locale: 'en' },
            error: null,
        });

        await sendDefacementAlert({ workspace_id: 'ws_1', url: 'https://example.com' }, 41.2, Buffer.from('png'));

        expect(caption()).toContain('DEFACEMENT ALERT');
        expect(caption()).not.toContain('⁦');
    });
});

describe('WhatsApp text incident alert (downtime / SSL)', () => {
    const OLD_ENV = { ...process.env };
    beforeAll(() => {
        process.env.WHATSAPP_PHONE_NUMBER_ID = '123';
        process.env.WHATSAPP_ACCESS_TOKEN = 'tok';
    });
    afterAll(() => { process.env = OLD_ENV; });

    function textBody() {
        const messageCall = mockAxiosPost.mock.calls.find(([url]) => url.endsWith('/messages'));
        return messageCall?.[1]?.text?.body || '';
    }

    it('renders the same fields as the email, in the workspace language', async () => {
        mockSingle.mockResolvedValue({
            data: { whatsapp_number: '+971500000000', name: 'Acme', locale: 'en' },
            error: null,
        });

        await sendTextIncidentAlert(
            { url: 'https://example.com' },
            { type: 'downtime', severity: 'high', details: { status_code: 503 } },
            { whatsapp_number: '+971500000000', name: 'Acme', locale: 'en' }
        );

        expect(textBody()).toContain('MONITORING ALERT');
        expect(textBody()).toContain('Downtime');
        expect(textBody()).toContain('503');
        expect(textBody()).not.toContain('alerts.whatsapp.');
    });

    it('localises and isolates machine-readable values for an Arabic workspace', async () => {
        mockSingle.mockResolvedValue({
            data: { whatsapp_number: '+971500000000', name: 'أكمل', locale: 'ar' },
            error: null,
        });

        await sendTextIncidentAlert(
            { url: 'https://example.com' },
            { type: 'ssl_expiry', severity: 'critical', details: { message: 'انتهت صلاحية الشهادة' } },
            { whatsapp_number: '+971500000000', name: 'أكمل', locale: 'ar' }
        );

        expect(textBody()).toContain('تنبيه مراقبة');
        expect(textBody()).toContain('⁦https://example.com⁩');
        expect(textBody()).toContain('انتهت صلاحية الشهادة');
    });
});
