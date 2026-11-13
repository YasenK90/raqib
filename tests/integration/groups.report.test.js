'use strict';

// ============================================================================
// Client reports (per-group PDF)
// ----------------------------------------------------------------------------
// The agency feature: one client, one branded report, delivered to the
// client's contact address. Pinned: the plan gate, the workspace scoping of
// the group lookup, the no-contact-email guard, and that the PDF is generated
// with the group's domains and "Prepared for" branding — the two things that
// make it a client report rather than the weekly one re-sent.
// ============================================================================

const request = require('supertest');

const mockGenerateReport = jest.fn();
const mockSendReport = jest.fn();

jest.mock('../../src/alerts/pdfReport', () => ({
    generateReport: (...a) => mockGenerateReport(...a),
    sendReport: (...a) => mockSendReport(...a),
    startReportCron: jest.fn(),
}));

jest.mock('../../src/config/supabase', () => ({
    supabaseAdmin: { from: jest.fn(() => mockFrom()) },
    createUserClient: jest.fn(),
}));

jest.mock('../../src/middleware/rateLimiter', () => ({
    rateLimiter: () => (req, res, next) => next(),
}));

const role = { current: 'owner' };
const plan = { current: 'professional' };

jest.mock('../../src/middleware/auth', () => ({
    requireAuth: jest.fn((req, res, next) => {
        req.user = { id: 'usr_1', email: 'owner@acme.example' };
        req.accessToken = 'fake';
        req.userClient = { from: jest.fn(() => mockUserClientChain()) };
        next();
    }),
    requireWorkspace: jest.fn((req, res, next) => {
        req.workspace = { id: 'ws_1', name: 'Acme', locale: 'en', plan_tier: plan.current };
        req.membership = { role: role.current };
        next();
    }),
    requireRole: (...roles) => (req, res, next) => {
        if (!req.membership || !roles.includes(req.membership.role)) {
            return res.status(403).json({ error: 'Forbidden', message: 'insufficient role' });
        }
        next();
    },
}));

// `from()` answers per table; each test re-points the chains it needs.
let tableChains = {};
function mockFrom() {
    const chain = {
        select: jest.fn(() => chain),
        eq: jest.fn(() => chain),
        gte: jest.fn(() => chain),
        order: jest.fn(() => chain),
        limit: jest.fn(() => chain),
        maybeSingle: jest.fn(() => Promise.resolve(tableChains.maybeSingle || { data: null, error: null })),
        then: (resolve) => resolve(tableChains.list || { data: null, error: null }),
    };
    return chain;
}
function mockUserClientChain() {
    const chain = {
        select: jest.fn(() => chain),
        eq: jest.fn(() => chain),
        maybeSingle: jest.fn(() => Promise.resolve(tableChains.userMaybeSingle || { data: null, error: null })),
    };
    return chain;
}

const app = require('../../server');

const GROUP_ID = '11111111-1111-4111-8111-111111111111';

const GROUP = { id: GROUP_ID, name: 'Nova LLC', contact_email: 'client@nova.example' };
const DOMAIN_ROWS = [
    { id: 'dom_1', url: 'https://nova.example/', last_status: 'healthy', is_active: true, incidents: [] },
];

beforeEach(() => {
    jest.clearAllMocks();
    role.current = 'owner';
    plan.current = 'professional';
    tableChains = {
        maybeSingle: { data: GROUP, error: null },
        list: { data: DOMAIN_ROWS, error: null },
    };
    mockGenerateReport.mockResolvedValue(Buffer.from('%PDF-fake'));
    mockSendReport.mockResolvedValue({ messageId: 'x' });
});

describe('POST /api/groups/:id/report', () => {
    it('generates a branded PDF for the group and delivers it to the client', async () => {
        const res = await request(app).post(`/api/groups/${GROUP_ID}/report`);

        expect(res.status).toBe(202);
        expect(mockGenerateReport).toHaveBeenCalledWith(
            expect.objectContaining({ name: 'Acme', locale: 'en' }),
            DOMAIN_ROWS,
            expect.any(Date),
            expect.any(Date),
            'Nova LLC'                       // preparedFor — the client branding
        );
        expect(mockSendReport).toHaveBeenCalledWith(
            expect.objectContaining({ email: 'client@nova.example' }),
            expect.any(Buffer),
            expect.any(Date),
            expect.any(Date),
            expect.objectContaining({ heading: expect.any(String) })
        );
    });

    it('gates on the plan’s pdf_reports feature', async () => {
        plan.current = 'starter';

        const res = await request(app).post(`/api/groups/${GROUP_ID}/report`);

        expect(res.status).toBe(403);
        expect(res.body.error).toBe('PlanFeatureUnavailable');
        expect(mockGenerateReport).not.toHaveBeenCalled();
    });

    it('404s a group outside the caller workspace', async () => {
        tableChains.maybeSingle = { data: null, error: null };

        const res = await request(app).post(`/api/groups/${GROUP_ID}/report`);

        expect(res.status).toBe(404);
        expect(mockGenerateReport).not.toHaveBeenCalled();
    });

    it('refuses to send without a client contact address', async () => {
        tableChains.maybeSingle = { data: { ...GROUP, contact_email: null }, error: null };

        const res = await request(app).post(`/api/groups/${GROUP_ID}/report`);

        expect(res.status).toBe(400);
        expect(res.body.error).toBe('NoContactEmail');
        expect(mockSendReport).not.toHaveBeenCalled();
    });

    it('denies members — reports carry the agency’s name to a client', async () => {
        role.current = 'member';

        const res = await request(app).post(`/api/groups/${GROUP_ID}/report`);

        expect(res.status).toBe(403);
        expect(mockGenerateReport).not.toHaveBeenCalled();
    });
});
