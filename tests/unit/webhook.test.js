'use strict';

// ============================================================================
// Webhook channel — envelope contract + delivery
// ----------------------------------------------------------------------------
// The envelope is a public contract (consumers key off event/incident.type/
// status), so it is pinned field by field: keys appear, values are the right
// shapes, and the human text rides along. Delivery is one POST with the
// workspace's own URL — failures belong to the dispatcher, not here.
// ============================================================================

const mockAxiosPost = jest.fn().mockResolvedValue({});
jest.mock('axios', () => ({ post: (...a) => mockAxiosPost(...a) }));

const { buildEnvelope, sendWebhookAlert } = require('../../src/alerts/webhook');

const WORKSPACE = { id: 'ws_1', name: 'Acme', locale: 'en', webhook_url: 'https://hooks.acme.example/sentinel' };
const DOMAIN = { domainId: 'dom_1', url: 'https://acme.example/' };
const INCIDENT = { id: 'inc_1', type: 'downtime', severity: 'high', status: 'open', details: { status_code: 503 } };

beforeEach(() => {
    mockAxiosPost.mockClear();
});

describe('buildEnvelope', () => {
    it('carries the contract fields for an opened incident', () => {
        const envelope = buildEnvelope({ event: 'opened', domain: DOMAIN, incident: INCIDENT, workspace: WORKSPACE });

        expect(envelope.event).toBe('opened');
        expect(envelope.workspace).toEqual({ id: 'ws_1', name: 'Acme' });
        expect(envelope.domain).toEqual({ id: 'dom_1', url: 'https://acme.example/' });
        expect(envelope.incident).toEqual({
            id: 'inc_1', type: 'downtime', severity: 'high', status: 'open', details: { status_code: 503 },
        });
        expect(envelope.occurred_at).toEqual(expect.any(String));
        expect(envelope.text).toContain('Downtime');
    });

    it('renders the recovery text for resolved events', () => {
        const envelope = buildEnvelope({
            event: 'resolved', domain: DOMAIN,
            incident: { ...INCIDENT, status: 'resolved' }, workspace: WORKSPACE,
        });
        expect(envelope.text).toContain('Recovered');
    });

    it('localizes the text for an Arabic workspace', () => {
        const envelope = buildEnvelope({
            event: 'opened', domain: DOMAIN, incident: INCIDENT,
            workspace: { ...WORKSPACE, locale: 'ar' },
        });
        expect(envelope.text).toContain('تنبيه مراقبة');
    });
});

describe('sendWebhookAlert', () => {
    it('POSTs the envelope as JSON to the workspace URL', async () => {
        await sendWebhookAlert({ event: 'opened', domain: DOMAIN, incident: INCIDENT, workspace: WORKSPACE });

        expect(mockAxiosPost).toHaveBeenCalledTimes(1);
        const [url, rawBody, config] = mockAxiosPost.mock.calls[0];
        expect(url).toBe('https://hooks.acme.example/sentinel');
        // The POST body is the exact raw string the signature covers.
        expect(JSON.parse(rawBody).event).toBe('opened');
        expect(config.headers['Content-Type']).toBe('application/json');
        expect(config.timeout).toBe(10000);
    });

    it('is a no-op without a destination', async () => {
        await sendWebhookAlert({
            event: 'opened', domain: DOMAIN, incident: INCIDENT,
            workspace: { ...WORKSPACE, webhook_url: null },
        });
        expect(mockAxiosPost).not.toHaveBeenCalled();
    });

    it('lets failures propagate — the dispatcher records them', async () => {
        mockAxiosPost.mockRejectedValueOnce(new Error('connection refused'));
        await expect(sendWebhookAlert({
            event: 'opened', domain: DOMAIN, incident: INCIDENT, workspace: WORKSPACE,
        })).rejects.toThrow('connection refused');
    });
});
