'use strict';

// One dispatch point for every alert. What these tests protect is the property
// that makes suppression trustworthy: a caller cannot reach a transport without
// passing the policy, and whatever the policy decided is recorded on the incident
// so the UI can explain a silence.

const mockFrom = jest.fn();
const mockSendIncidentEmail = jest.fn();
const mockSendRecoveryEmail = jest.fn();
const mockSendDefacementAlert = jest.fn();

jest.mock('../../src/config/supabase', () => ({
    supabaseAdmin: {
        from: (...args) => mockFrom(...args),
        auth: { admin: { getUserByEmail: jest.fn().mockResolvedValue({ data: { user: { email_confirmed_at: '2026-01-01T00:00:00Z' } }, error: null }) } },
    }
}));

jest.mock('../../src/alerts/incidentEmail', () => ({
    sendIncidentEmail: (...args) => mockSendIncidentEmail(...args),
    sendRecoveryEmail: (...args) => mockSendRecoveryEmail(...args),
    getWorkspaceEmail: jest.fn()
}));

jest.mock('../../src/alerts/whatsapp', () => ({
    sendDefacementAlert: (...args) => mockSendDefacementAlert(...args)
}));

const { notifyIncident } = require('../../src/alerts/dispatch');

const WORKSPACE = {
    id: 'ws_1',
    name: 'Acme',
    email: 'ops@acme.example',
    locale: 'en',
    whatsapp_number: '+971500000000',
    alert_prefs: null
};

/** Wire up the three reads the dispatcher makes, plus the incident update. */
function stubReads({ workspace = WORKSPACE, domainPrefs = null, windows = [] } = {}) {
    const updates = [];

    mockFrom.mockImplementation((table) => {
        if (table === 'workspaces') {
            return chain({ maybeSingle: { data: workspace, error: null } });
        }
        if (table === 'oncall_schedules') {
            return chain({ maybeSingle: { data: null, error: null } });
        }
        if (table === 'domains') {
            return chain({ maybeSingle: { data: { alert_prefs: domainPrefs }, error: null } });
        }
        if (table === 'maintenance_windows') {
            return chain({ resolved: { data: windows, error: null } });
        }
        if (table === 'incident_logs') {
            const c = {};
            for (const m of ['select', 'eq', 'or', 'is']) c[m] = jest.fn(() => c);
            c.update = jest.fn((patch) => { updates.push(patch); return c; });
            c.then = (resolve) => resolve({ data: null, error: null });
            return c;
        }
        return chain({});
    });

    return updates;
}

function chain(terminal) {
    const c = {};
    for (const m of ['select', 'eq', 'or', 'is', 'update', 'order']) c[m] = jest.fn(() => c);
    c.maybeSingle = jest.fn(() => Promise.resolve(terminal.maybeSingle ?? { data: null, error: null }));
    c.single = jest.fn(() => Promise.resolve(terminal.single ?? { data: null, error: null }));
    c.then = (resolve) => resolve(terminal.resolved ?? { data: null, error: null });
    return c;
}

const DEFACEMENT = {
    id: 'inc_1',
    type: 'defacement',
    severity: 'critical',
    status: 'open',
    details: { variance: 61.2 }
};

const target = { workspaceId: 'ws_1', domainId: 'dom_1', url: 'https://acme.example/' };

describe('notifyIncident', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        mockSendIncidentEmail.mockResolvedValue(undefined);
        mockSendRecoveryEmail.mockResolvedValue(undefined);
        mockSendDefacementAlert.mockResolvedValue(undefined);
    });

    it('sends on both channels and stamps notified_at', async () => {
        const updates = stubReads();

        const result = await notifyIncident({ ...target, incident: DEFACEMENT, screenshot: Buffer.from('png') });

        expect(result.notified).toBe(true);
        expect(mockSendIncidentEmail).toHaveBeenCalledTimes(1);
        expect(mockSendDefacementAlert).toHaveBeenCalledTimes(1);
        expect(updates[0]).toEqual(expect.objectContaining({
            notified_at: expect.any(String),
            suppressed_reason: null
        }));
    });

    it('records why it stayed quiet inside a maintenance window', async () => {
        const updates = stubReads({
            windows: [{
                recurrence: 'daily', start_time: '00:00', end_time: '23:59',
                timezone: 'Asia/Dubai', is_active: true
            }]
        });

        const result = await notifyIncident({ ...target, incident: DEFACEMENT });

        expect(result.notified).toBe(false);
        expect(result.reason).toBe('maintenance_window');
        expect(mockSendIncidentEmail).not.toHaveBeenCalled();
        expect(mockSendDefacementAlert).not.toHaveBeenCalled();
        // The incident is still recorded — only the notification was withheld.
        expect(updates[0]).toEqual(expect.objectContaining({
            suppressed_reason: 'maintenance_window'
        }));
        // The receipt of any earlier alert is never erased by a later suppression.
        expect(updates[0].notified_at).toBeUndefined();
    });

    it('applies a per-domain override over the workspace preference', async () => {
        stubReads({
            workspace: { ...WORKSPACE, alert_prefs: { email: true, whatsapp: true } },
            domainPrefs: { whatsapp: false }
        });

        await notifyIncident({ ...target, incident: DEFACEMENT, screenshot: Buffer.from('png') });

        expect(mockSendIncidentEmail).toHaveBeenCalledTimes(1);
        expect(mockSendDefacementAlert).not.toHaveBeenCalled();
    });

    it('respects a workspace severity threshold', async () => {
        const updates = stubReads({
            workspace: { ...WORKSPACE, alert_prefs: { min_severity: 'critical' } }
        });

        const result = await notifyIncident({
            ...target,
            incident: { ...DEFACEMENT, severity: 'high' }
        });

        expect(result.notified).toBe(false);
        expect(updates[0].suppressed_reason).toBe('below_severity_threshold');
    });

    it('sends a recovery email on the resolved event', async () => {
        stubReads();

        await notifyIncident({
            ...target,
            event: 'resolved',
            incident: { ...DEFACEMENT, status: 'resolved', resolution: 'recovered' }
        });

        expect(mockSendRecoveryEmail).toHaveBeenCalledTimes(1);
        expect(mockSendIncidentEmail).not.toHaveBeenCalled();
        // A recovery never carries a WhatsApp screenshot — there is nothing to show.
        expect(mockSendDefacementAlert).not.toHaveBeenCalled();
    });

    it('only uses WhatsApp for defacement, matching the transport it has', async () => {
        stubReads();

        await notifyIncident({
            ...target,
            incident: { id: 'inc_2', type: 'downtime', severity: 'high', status: 'open', details: {} }
        });

        expect(mockSendIncidentEmail).toHaveBeenCalledTimes(1);
        expect(mockSendDefacementAlert).not.toHaveBeenCalled();
    });

    it('reports a partial send rather than failing the check', async () => {
        // A transport outage must never fail a domain check that already succeeded.
        stubReads();
        mockSendDefacementAlert.mockRejectedValue(new Error('Meta API 500'));

        const result = await notifyIncident({
            ...target, incident: DEFACEMENT, screenshot: Buffer.from('png')
        });

        expect(result.notified).toBe(true);
        expect(result.failures).toEqual(['whatsapp']);
        expect(mockSendIncidentEmail).toHaveBeenCalledTimes(1);
    });

    it('stays quiet and says so when the workspace has no email', async () => {
        const updates = stubReads({ workspace: { ...WORKSPACE, email: null, whatsapp_number: null } });

        const result = await notifyIncident({ ...target, incident: DEFACEMENT });

        expect(result.notified).toBe(false);
        expect(updates[0].suppressed_reason).toBe('no_channel_configured');
    });

    it('does nothing at all when the workspace cannot be read', async () => {
        stubReads({ workspace: null });

        const result = await notifyIncident({ ...target, incident: DEFACEMENT });

        expect(result.notified).toBe(false);
        expect(mockSendIncidentEmail).not.toHaveBeenCalled();
    });
});
