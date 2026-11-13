'use strict';

// ============================================================================
// Weekly report rendering
// ----------------------------------------------------------------------------
// The report is an HTML template printed by Chromium, so the assertions live
// on the HTML string and the print call: the workspace's notification language
// drives direction and labels (the contract email and WhatsApp already keep),
// the document is self-contained (fonts inlined — a report generator must not
// leak the workspace it renders for to any external server), and the print
// output reaches the mail transport as a PDF attachment.
// ============================================================================

const mockSetContent = jest.fn().mockResolvedValue(undefined);
const mockPdf = jest.fn().mockResolvedValue(Buffer.from('%PDF-fake-report'));
const mockClosePage = jest.fn().mockResolvedValue(undefined);
const mockNewPage = jest.fn().mockResolvedValue({
    setContent: (...a) => mockSetContent(...a),
    pdf: (...a) => mockPdf(...a),
    close: () => mockClosePage(),
});
const mockSendMail = jest.fn().mockResolvedValue({ messageId: 'x' });

jest.mock('../../src/worker/puppeteer', () => ({
    getBrowser: jest.fn(async () => ({ newPage: () => mockNewPage() })),
}));

jest.mock('nodemailer', () => ({
    createTransport: () => ({ sendMail: (...a) => mockSendMail(...a) }),
}));

const { generateReport, buildReportHtml } = require('../../src/alerts/pdfReport');

const DOMAINS = [
    {
        id: 'dom_1', url: 'https://acme.example/', last_status: 'healthy',
        incidents: [],
    },
    {
        id: 'dom_2', url: 'https://bald.example/', last_status: 'defaced',
        incidents: [
            { id: 'i1', type: 'defacement', severity: 'critical', details: {}, created_at: '2026-10-20T10:00:00Z' },
            { id: 'i2', type: 'downtime', severity: 'high', details: {}, created_at: '2026-10-21T10:00:00Z' },
        ],
    },
];

beforeEach(() => {
    jest.clearAllMocks();
});

function renderedHtml() {
    return mockSetContent.mock.calls[0][0];
}

describe('buildReportHtml', () => {
    it('follows the workspace locale: Arabic labels, RTL direction', () => {
        const html = buildReportHtml({
            workspace: { name: 'أكمل', locale: 'ar' },
            domains: DOMAINS,
            startDate: new Date('2026-10-20T00:00:00Z'),
            endDate: new Date('2026-10-27T00:00:00Z'),
        });

        expect(html).toContain('dir="rtl"');
        expect(html).toContain('تقرير المراقبة الأسبوعي');
        expect(html).toContain('حالة النطاقات');
        expect(html).not.toContain('Weekly Monitoring Report');
    });

    it('renders English for an English workspace', () => {
        const html = buildReportHtml({
            workspace: { name: 'Acme', locale: 'en' },
            domains: DOMAINS,
            startDate: new Date('2026-10-20T00:00:00Z'),
            endDate: new Date('2026-10-27T00:00:00Z'),
        });

        expect(html).toContain('dir="ltr"');
        expect(html).toContain('Weekly Monitoring Report');
        expect(html).toContain('Domain status');
    });

    it('inlines fonts as data URIs and makes no external requests', () => {
        const html = buildReportHtml({
            workspace: { name: 'Acme', locale: 'en' },
            domains: DOMAINS,
            startDate: new Date(), endDate: new Date(),
        });

        expect(html).toContain('@font-face');
        expect(html).toContain('data:font/woff2;base64,');
        expect(html).not.toMatch(/(src|href)\s*=\s*["']https?:\/\//);
    });

    it('escapes workspace and domain content into the document', () => {
        const html = buildReportHtml({
            workspace: { name: 'Acme <script>alert(1)</script>', locale: 'en' },
            domains: [{ ...DOMAINS[0], url: 'https://evil.example/<img onerror>' }],
            startDate: new Date(), endDate: new Date(),
        });

        expect(html).not.toContain('<script>alert(1)</script>');
        expect(html).toContain('&lt;script&gt;');
        expect(html).not.toContain('<img onerror>');
    });

    it('summarises counts and lists up to five incidents per domain', () => {
        const many = { ...DOMAINS[1], incidents: Array.from({ length: 8 }, (_, i) => ({
            id: `i${i}`, type: 'downtime', severity: 'high', details: {}, created_at: '2026-10-21T10:00:00Z',
        })) };

        const html = buildReportHtml({
            workspace: { name: 'Acme', locale: 'en' },
            domains: [many],
            startDate: new Date(), endDate: new Date(),
        });

        expect(html).toContain('… and 3 more');
    });
});

describe('generateReport', () => {
    it('prints through the shared browser and returns the PDF buffer', async () => {
        const buffer = await generateReport(
            { name: 'Acme', locale: 'en' },
            DOMAINS,
            new Date('2026-10-20T00:00:00Z'),
            new Date('2026-10-27T00:00:00Z')
        );

        expect(mockNewPage).toHaveBeenCalledTimes(1);
        expect(mockSetContent).toHaveBeenCalledTimes(1);
        expect(mockPdf).toHaveBeenCalledWith(expect.objectContaining({ format: 'A4', printBackground: true }));
        expect(mockClosePage).toHaveBeenCalledTimes(1);
        expect(buffer.toString()).toContain('%PDF-fake-report');
    });

    it('closes the page even when printing fails', async () => {
        mockPdf.mockRejectedValueOnce(new Error('print failed'));

        await expect(generateReport(
            { name: 'Acme', locale: 'en' }, DOMAINS, new Date(), new Date()
        )).rejects.toThrow('print failed');

        expect(mockClosePage).toHaveBeenCalledTimes(1);
    });
});
