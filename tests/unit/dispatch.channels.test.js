'use strict';

// ============================================================================
// Dispatcher channel fan-out
// ----------------------------------------------------------------------------
// notifyIncident decides, sends, records. The policy layer is tested pure at
// its own boundary; what is pinned here is that the *wiring* honours it: a
// disabled channel is not sent, a failing transport costs its channel and not
// the dispatch, recoveries reach the text channels but never WhatsApp, and a
// caller-supplied channel constraint (the escalation sweep's email-only rule)
// holds even when every destination is configured.
// ============================================================================

const mockWorkspaces = { data: null, error: null };
const mockDomains = { data: null, error: null };
const mockStatusPage = { data: null, error: null };
const mockUpdatePatches = [];

jest.mock('../../src/config/supabase', () => ({
    supabaseAdmin: {
        auth: {
            admin: {
                getUserByEmail: jest.fn().mockResolvedValue({
                    data: { user: { id: 'usr_1', email_confirmed_at: '2026-01-01T00:00:00Z' } },
                    error: null,
                }),
            },
        },
        from: jest.fn((table) => {
            const chain = {
                select: jest.fn(() => chain),
                eq: jest.fn(() => chain),
                update: jest.fn((patch) => { mockUpdatePatches.push(patch); return chain; }),
                or: jest.fn(() => Promise.resolve({ data: [], error: null })),
                maybeSingle: jest.fn(() => {
                    if (table === 'workspaces') return Promise.resolve(mockWorkspaces);
                    if (table === 'domains') return Promise.resolve(mockDomains);
                    if (table === 'oncall_schedules') return Promise.resolve({ data: null, error: null });
                    if (table === 'status_pages') return Promise.resolve(mockStatusPage);
                    return Promise.resolve({ data: null, error: null });
                }),
                then: (resolve) => resolve({ data: null, error: null }),
            };
            return chain;
        }),
    },
}));

jest.mock('../../src/alerts/incidentEmail', () => ({
    sendIncidentEmail: jest.fn().mockResolvedValue({}),
    sendRecoveryEmail: jest.fn().mockResolvedValue({}),
}));
jest.mock('../../src/alerts/whatsapp', () => ({
    sendDefacementAlert: jest.fn().mockResolvedValue({}),
    sendTextIncidentAlert: jest.fn().mockResolvedValue({}),
    sendTemplateAlert: jest.fn().mockResolvedValue(true),
}));
jest.mock('../../src/alerts/slack', () => ({
    sendSlackIncidentAlert: jest.fn().mockResolvedValue({}),
    sendSlackRecoveryAlert: jest.fn().mockResolvedValue({}),
}));
jest.mock('../../src/alerts/telegram', () => ({
    sendTelegramIncidentAlert: jest.fn().mockResolvedValue({}),
    sendTelegramRecoveryAlert: jest.fn().mockResolvedValue({}),
}));
jest.mock('../../src/alerts/webhook', () => ({
    sendWebhookAlert: jest.fn().mockResolvedValue({}),
}));

const { notifyIncident } = require('../../src/alerts/dispatch');
const { sendIncidentEmail } = require('../../src/alerts/incidentEmail');
const { sendTextIncidentAlert, sendDefacementAlert, sendTemplateAlert } = require('../../src/alerts/whatsapp');
const { sendSlackIncidentAlert, sendSlackRecoveryAlert } = require('../../src/alerts/slack');
const { sendTelegramIncidentAlert, sendTelegramRecoveryAlert } = require('../../src/alerts/telegram');
const { sendWebhookAlert } = require('../../src/alerts/webhook');
const { sendSlackRecoveryAlert: slackRecovery } = require('../../src/alerts/slack');

const WORKSPACE = {
    id: 'ws_1',
    name: 'Acme',
    email: 'ops@acme.test',
    locale: 'en',
    whatsapp_number: '+971500000000',
    slack_webhook_url: 'https://hooks.slack.com/services/T0000/B0000/x',
    telegram_chat_id: '-1001234567890',
    webhook_url: 'https://hooks.acme.example/sentinel',
    alert_prefs: null,
};

const INCIDENT = { id: 'inc_1', type: 'downtime', severity: 'high', status: 'open', details: { status_code: 503 } };

beforeEach(() => {
    jest.clearAllMocks();
    mockUpdatePatches.length = 0;
    mockWorkspaces.data = { ...WORKSPACE };
    mockWorkspaces.error = null;
    mockDomains.data = null;
    mockDomains.error = null;
    mockStatusPage.data = null;
    mockStatusPage.error = null;
    // Channel reachability requires env credentials as well as destinations.
    process.env.WHATSAPP_PHONE_NUMBER_ID = '123';
    process.env.WHATSAPP_ACCESS_TOKEN = 'tok';
    process.env.TELEGRAM_BOT_TOKEN = 'bot';
});

afterEach(() => {
    delete process.env.WHATSAPP_PHONE_NUMBER_ID;
    delete process.env.WHATSAPP_ACCESS_TOKEN;
    delete process.env.TELEGRAM_BOT_TOKEN;
});

afterEach(() => {
    delete process.env.WHATSAPP_PHONE_NUMBER_ID;
    delete process.env.WHATSAPP_ACCESS_TOKEN;
    delete process.env.TELEGRAM_BOT_TOKEN;
});

describe('notifyIncident channel fan-out', () => {
    it('sends a downtime incident on every configured text channel plus email', async () => {
        const result = await notifyIncident({
            workspaceId: 'ws_1', domainId: 'dom_1', url: 'https://acme.example/', incident: INCIDENT,
        });

        expect(result.notified).toBe(true);
        expect(result.channels).toEqual(['email', 'whatsapp', 'slack', 'telegram', 'webhook']);
        expect(sendIncidentEmail).toHaveBeenCalledTimes(1);
        expect(sendTextIncidentAlert).toHaveBeenCalledTimes(1);
        expect(sendSlackIncidentAlert).toHaveBeenCalledTimes(1);
        expect(sendTelegramIncidentAlert).toHaveBeenCalledTimes(1);
        expect(sendWebhookAlert).toHaveBeenCalledTimes(1);
        // The webhook envelope is machine-consumed: event and machine fields present.
        expect(sendWebhookAlert).toHaveBeenCalledWith(expect.objectContaining({
            event: 'opened',
            incident: expect.objectContaining({ type: 'downtime', severity: 'high' }),
        }));
        expect(mockUpdatePatches[0]).toEqual(
            expect.objectContaining({ notified_at: expect.any(String), suppressed_reason: null })
        );
    });

    it('honours a disabled channel from alert_prefs without calling it', async () => {
        mockDomains.data = { alert_prefs: { slack: false } };

        await notifyIncident({
            workspaceId: 'ws_1', domainId: 'dom_1', url: 'https://acme.example/', incident: INCIDENT,
        });

        expect(sendSlackIncidentAlert).not.toHaveBeenCalled();
        expect(sendTelegramIncidentAlert).toHaveBeenCalledTimes(1);
        expect(sendWebhookAlert).toHaveBeenCalledTimes(1);
    });

    it('collects a failing transport as a channel failure without losing the others', async () => {
        sendSlackIncidentAlert.mockRejectedValue(new Error('webhook 500'));

        const result = await notifyIncident({
            workspaceId: 'ws_1', domainId: 'dom_1', url: 'https://acme.example/', incident: INCIDENT,
        });

        expect(result.notified).toBe(true);
        expect(result.failures).toEqual(['slack']);
        expect(sendTelegramIncidentAlert).toHaveBeenCalledTimes(1);
        expect(sendWebhookAlert).toHaveBeenCalledTimes(1);
    });

    it('sends recoveries to email and the text channels, never WhatsApp', async () => {
        const resolved = { ...INCIDENT, status: 'resolved' };

        const result = await notifyIncident({
            workspaceId: 'ws_1', domainId: 'dom_1', url: 'https://acme.example/', incident: resolved, event: 'resolved',
        });

        expect(result.notified).toBe(true);
        expect(sendSlackRecoveryAlert).toHaveBeenCalledTimes(1);
        expect(sendTelegramRecoveryAlert).toHaveBeenCalledTimes(1);
        expect(sendWebhookAlert).toHaveBeenCalledTimes(1);
        // The webhook covers recoveries itself — its envelope carries event.
        expect(sendWebhookAlert.mock.calls[0][0].event).toBe('resolved');
        expect(sendTextIncidentAlert).not.toHaveBeenCalled();
        expect(sendDefacementAlert).not.toHaveBeenCalled();
    });

    it('treats unconfigured destinations as unreachable, not suppressed-by-preference', async () => {
        mockWorkspaces.data = { ...WORKSPACE, slack_webhook_url: null, telegram_chat_id: null, webhook_url: null };

        const result = await notifyIncident({
            workspaceId: 'ws_1', domainId: 'dom_1', url: 'https://acme.example/', incident: INCIDENT,
        });

        // email + whatsapp still reachable — so the dispatch succeeds and the
        // unreachable text channels are simply absent from the receipt.
        expect(result.notified).toBe(true);
        expect(result.channels).toEqual(['email', 'whatsapp']);
        expect(sendSlackIncidentAlert).not.toHaveBeenCalled();
        expect(sendWebhookAlert).not.toHaveBeenCalled();
    });

    it('keeps a caller-supplied channel constraint even with every destination set', async () => {
        // The escalation sweep re-fires email-only: the WhatsApp defacement
        // message is a screenshot-first alert a re-fire cannot honestly send.
        const result = await notifyIncident({
            workspaceId: 'ws_1', domainId: 'dom_1', url: 'https://acme.example/',
            incident: { ...INCIDENT, type: 'defacement', severity: 'critical' },
            channels: ['email'],
        });

        expect(result.channels).toEqual(['email']);
        expect(sendIncidentEmail).toHaveBeenCalledTimes(1);
        expect(sendSlackIncidentAlert).not.toHaveBeenCalled();
        expect(sendTelegramIncidentAlert).not.toHaveBeenCalled();
        expect(sendTextIncidentAlert).not.toHaveBeenCalled();
    });

    it('sends the approved template to confirmed subscriber WhatsApp numbers', async () => {
        mockStatusPage.data = {
            id: 'sp_1',
            status_page_subscribers: [
                { email: 'a@client.test', whatsapp_number: '+971501111111' },
                { email: 'b@client.test', whatsapp_number: null },
                { email: 'c@client.test', whatsapp_number: '+971501111111' }, // duplicate
            ],
        };

        await notifyIncident({
            workspaceId: 'ws_1', domainId: 'dom_1', url: 'https://acme.example/', incident: INCIDENT,
        });

        // Deduped to one template send, workspace's own number NOT repeated.
        expect(sendTemplateAlert).toHaveBeenCalledTimes(1);
        expect(sendTemplateAlert).toHaveBeenCalledWith('+971501111111', [
            'Acme', 'https://acme.example/', 'downtime', 'high',
        ]);
        expect(sendTextIncidentAlert).toHaveBeenCalledTimes(1); // workspace copy still plain text
    });

    it('subscriber numbers alone make the whatsapp channel reachable', async () => {
        // The workspace never set its own number — subscribers still get
        // their template copy, and the dispatch counts whatsapp as sent.
        mockWorkspaces.data = { ...WORKSPACE, whatsapp_number: null };
        mockStatusPage.data = {
            id: 'sp_1',
            status_page_subscribers: [{ email: 'a@client.test', whatsapp_number: '+971501111111' }],
        };

        const result = await notifyIncident({
            workspaceId: 'ws_1', domainId: 'dom_1', url: 'https://acme.example/', incident: INCIDENT,
        });

        expect(result.channels).toContain('whatsapp');
        expect(sendTemplateAlert).toHaveBeenCalledTimes(1);
        expect(sendTextIncidentAlert).not.toHaveBeenCalled();
    });

    it('sends no subscriber WhatsApp on recoveries', async () => {
        mockStatusPage.data = {
            id: 'sp_1',
            status_page_subscribers: [{ email: 'a@client.test', whatsapp_number: '+971501111111' }],
        };

        await notifyIncident({
            workspaceId: 'ws_1', domainId: 'dom_1', url: 'https://acme.example/',
            incident: { ...INCIDENT, status: 'resolved' }, event: 'resolved',
        });

        expect(sendTemplateAlert).not.toHaveBeenCalled();
    });
});
