'use strict';

// ============================================================================
// sendTemplateAlert — business-initiated WhatsApp via an approved template
// ----------------------------------------------------------------------------
// Outside a 24h customer-service window the Cloud API only delivers template
// messages, so subscriber copies ride one env-configured approved template.
// Pinned here: the request shape (template name, language, positional body
// parameters), the env gate (unconfigured → skip, no send), and the return
// contract (true only when a send was actually attempted).
// ============================================================================

const mockAxios = jest.fn();

jest.mock('axios', () => ({ post: (...args) => mockAxios(...args) }));

const { sendTemplateAlert } = require('../../src/alerts/whatsapp');

const ENV_KEYS = ['WHATSAPP_PHONE_NUMBER_ID', 'WHATSAPP_ACCESS_TOKEN', 'WHATSAPP_ALERT_TEMPLATE', 'WHATSAPP_ALERT_TEMPLATE_LANGUAGE'];

beforeEach(() => {
    jest.clearAllMocks();
    process.env.WHATSAPP_PHONE_NUMBER_ID = '123';
    process.env.WHATSAPP_ACCESS_TOKEN = 'tok';
    process.env.WHATSAPP_ALERT_TEMPLATE = 'sentinel_incident_alert';
    delete process.env.WHATSAPP_ALERT_TEMPLATE_LANGUAGE;
    mockAxios.mockResolvedValue({ data: { messages: [{ id: 'wamid.x' }] } });
});

afterEach(() => {
    for (const k of ENV_KEYS) delete process.env[k];
});

describe('sendTemplateAlert', () => {
    it('posts a template message with positional body parameters', async () => {
        const sent = await sendTemplateAlert('+971501234567', ['Acme', 'https://a.example/', 'downtime', 'high']);

        expect(sent).toBe(true);
        expect(mockAxios).toHaveBeenCalledTimes(1);
        const [url, body] = mockAxios.mock.calls[0];
        // Base URL is captured at module load from env — pin the shape, not the id.
        expect(url).toMatch(/\/messages$/);
        expect(body).toMatchObject({
            messaging_product: 'whatsapp',
            to: '+971501234567',
            type: 'template',
            template: {
                name: 'sentinel_incident_alert',
                language: { code: 'en_US' },
                components: [{
                    type: 'body',
                    parameters: [
                        { type: 'text', text: 'Acme' },
                        { type: 'text', text: 'https://a.example/' },
                        { type: 'text', text: 'downtime' },
                        { type: 'text', text: 'high' },
                    ],
                }],
            },
        });
    });

    it('honours the configured template language', async () => {
        process.env.WHATSAPP_ALERT_TEMPLATE_LANGUAGE = 'ar';

        await sendTemplateAlert('+971501234567', ['x']);

        const body = mockAxios.mock.calls[0][1];
        expect(body.template.language.code).toBe('ar');
    });

    it('skips without a configured template (no request, false)', async () => {
        delete process.env.WHATSAPP_ALERT_TEMPLATE;

        const sent = await sendTemplateAlert('+971501234567', ['x']);

        expect(sent).toBe(false);
        expect(mockAxios).not.toHaveBeenCalled();
    });

    it('stringifies non-text parameters so a numeric severity never breaks the API', async () => {
        await sendTemplateAlert('+971501234567', ['Acme', 42]);

        expect(mockAxios.mock.calls[0][1].template.components[0].parameters).toEqual([
            { type: 'text', text: 'Acme' },
            { type: 'text', text: '42' },
        ]);
    });
});
