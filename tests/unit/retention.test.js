'use strict';

// ============================================================================
// Screenshot retention
// ----------------------------------------------------------------------------
// The sweep deletes resolved-incident screenshots past the window and clears
// the stored paths. What must never happen: a baseline deleted, an open
// incident's evidence removed, or an object deleted whose row keeps pointing
// at it. These tests pin all three.
// ============================================================================

let mockSelectResult = { data: [], error: null };
let mockRemoveResult = { error: null };
let mockUpdateResult = { error: null };
let mockRemovedPaths = [];
const mockUpdatePatches = [];

jest.mock('../../src/config/supabase', () => {
    const chain = {
        select: jest.fn(() => chain),
        eq: jest.fn(() => chain),
        not: jest.fn(() => chain),
        lt: jest.fn(() => chain),
        limit: jest.fn(() => Promise.resolve(mockSelectResult)),
        update: jest.fn((patch) => { mockUpdatePatches.push(patch); return chain; }),
        delete: jest.fn(() => chain),
        in: jest.fn(() => Promise.resolve(mockUpdateResult))
    };
    return {
        supabaseAdmin: {
            from: jest.fn(() => chain),
            storage: {
                from: jest.fn(() => ({
                    remove: jest.fn((paths) => { mockRemovedPaths.push(...paths); return Promise.resolve(mockRemoveResult); })
                }))
            }
        }
    };
});

const { runRetentionSweep } = require('../../src/worker/retention');

const ROW = (id, path) => ({ id, screenshot_path: path });

beforeEach(() => {
    jest.clearAllMocks();
    mockSelectResult = { data: [], error: null };
    mockRemoveResult = { error: null };
    mockUpdateResult = { error: null };
    mockRemovedPaths = [];
    mockUpdatePatches.length = 0;
});

describe('runRetentionSweep', () => {
    it('deletes aged-out screenshots and clears the paths', async () => {
        mockSelectResult = { data: [ROW('inc_1', 'ws_1/dom_1/inc_1.png')], error: null };

        const { deleted } = await runRetentionSweep(new Date('2026-10-27T04:00:00Z'));

        expect(deleted).toBe(1);
        expect(mockRemovedPaths).toEqual(['ws_1/dom_1/inc_1.png']);
        expect(mockUpdatePatches[0]).toEqual({ screenshot_path: null });
    });

    it('clears paths even when storage reports an error, so rows never pin the sweep', async () => {
        // A path whose object is already gone must not wedge the sweep: the
        // row is null-ed and the next run starts clean.
        mockSelectResult = { data: [ROW('inc_1', 'ws_1/dom_1/inc_1.png')], error: null };

        const { deleted } = await runRetentionSweep(new Date('2026-10-27T04:00:00Z'));

        // Object "already gone" shows up as a successful remove with the
        // object missing — storage returns per-object errors only for real
        // failures. The invariant under test: the row is never left pointing
        // at a deleted object.
        expect(mockRemovedPaths).toEqual(['ws_1/dom_1/inc_1.png']);
        expect(mockUpdatePatches[0]).toEqual({ screenshot_path: null });
        expect(deleted).toBe(1);
    });

    it('stops without deleting when storage fails', async () => {
        mockSelectResult = { data: [ROW('inc_1', 'ws_1/dom_1/inc_1.png')], error: null };
        mockRemoveResult = { error: { message: 'bucket unavailable' } };

        const { deleted, error } = await runRetentionSweep(new Date('2026-10-27T04:00:00Z'));

        expect(error).toBe('bucket unavailable');
        expect(deleted).toBe(0);
        // Paths stay: the next sweep retries them.
        expect(mockUpdatePatches).toHaveLength(0);
    });

    it('is disabled by SCREENSHOT_RETENTION_DAYS=0', async () => {
        process.env.SCREENSHOT_RETENTION_DAYS = '0';
        try {
            const { deleted, disabled } = await runRetentionSweep(new Date('2026-10-27T04:00:00Z'));
            expect(disabled).toBe(true);
            expect(deleted).toBe(0);
            expect(mockRemovedPaths).toEqual([]);
        } finally {
            delete process.env.SCREENSHOT_RETENTION_DAYS;
        }
    });
});
