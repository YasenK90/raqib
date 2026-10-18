'use strict';

// Scenarios 10-12 of the detection spec: both baselines move together, and one
// page load serves both detectors.

const mockGoto = jest.fn();
const mockContent = jest.fn();
const mockScreenshot = jest.fn();
const mockEvaluate = jest.fn();
const mockClose = jest.fn();
const mockUrl = jest.fn();

const PNG = Buffer.from('fake-png-bytes');

const DOM = {
    title: 'Acme Corp',
    text: 'Acme Corp Industrial Fittings since 1974.',
    tags: ['html', 'body', 'h1', 'p'],
    scripts: ['https://acme.example/app.js'],
    iframes: [],
    links: ['https://acme.example/about'],
    hiddenLinks: [],
    forms: [],
    canonical: 'https://acme.example/',
    robots: 'index,follow',
    finalUrl: 'https://acme.example/'
};

jest.mock('puppeteer', () => ({
    launch: jest.fn(async () => ({
        isConnected: () => true,
        on: jest.fn(),
        newPage: jest.fn(async () => ({
            setViewport: jest.fn(),
            setRequestInterception: jest.fn(),
            on: jest.fn(),
            goto: (...args) => mockGoto(...args),
            evaluate: (...args) => mockEvaluate(...args),
            screenshot: (...args) => mockScreenshot(...args),
            content: (...args) => mockContent(...args),
            url: (...args) => mockUrl(...args),
            close: (...args) => mockClose(...args)
        })),
        close: jest.fn()
    }))
}));

const { capturePage } = require('../../src/worker/puppeteer');

describe('capturePage — scenario 12: one navigation, both signals', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        mockGoto.mockResolvedValue(undefined);
        mockScreenshot.mockResolvedValue(PNG);
        mockContent.mockResolvedValue('<html><body><h1>Acme Corp</h1></body></html>');
        mockUrl.mockReturnValue('https://acme.example/');
        // First evaluate is the settle delay, second reads scrollHeight, third
        // runs the DOM extractor.
        mockEvaluate
            .mockResolvedValueOnce(undefined)
            .mockResolvedValueOnce(800)
            .mockResolvedValueOnce(DOM);
    });

    it('navigates exactly once and returns screenshot, html, finalUrl and dom', async () => {
        const result = await capturePage('https://acme.example/');

        // The whole point: the previous arrangement had a second function that
        // loaded the page again just to read its markup.
        expect(mockGoto).toHaveBeenCalledTimes(1);
        expect(mockScreenshot).toHaveBeenCalledTimes(1);
        expect(mockContent).toHaveBeenCalledTimes(1);

        expect(result.screenshot).toBe(PNG);
        expect(result.html).toContain('Acme Corp');
        expect(result.finalUrl).toBe('https://acme.example/');
        expect(result.dom).toEqual(DOM);
    });

    it('still returns the screenshot when DOM extraction throws', async () => {
        mockEvaluate.mockReset();
        mockEvaluate
            .mockResolvedValueOnce(undefined)
            .mockResolvedValueOnce(800)
            .mockRejectedValueOnce(new Error('Execution context destroyed'));

        const result = await capturePage('https://acme.example/');

        expect(result.screenshot).toBe(PNG);
        expect(result.dom).toBeNull();
        expect(mockGoto).toHaveBeenCalledTimes(1);
    });

    it('skips content work entirely when withDom is false', async () => {
        mockEvaluate.mockReset();
        mockEvaluate.mockResolvedValueOnce(undefined).mockResolvedValueOnce(800);

        const result = await capturePage('https://acme.example/', { withDom: false });

        expect(mockContent).not.toHaveBeenCalled();
        expect(result.dom).toBeNull();
        expect(result.screenshot).toBe(PNG);
    });

    it('closes the page even when the screenshot fails', async () => {
        mockScreenshot.mockRejectedValue(new Error('renderer crashed'));

        await expect(capturePage('https://acme.example/')).rejects.toThrow('renderer crashed');
        expect(mockClose).toHaveBeenCalled();
    });
});
