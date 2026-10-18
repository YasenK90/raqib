'use strict';

// The storage helper is the single place that knows bucket names, path layout,
// and that signed URLs are generated on read rather than stored. These tests
// pin all three, plus the rule that an upload failure degrades evidence without
// losing the incident.

const mockStorageFrom = jest.fn();

jest.mock('../../src/config/supabase', () => ({
    supabaseAdmin: {
        storage: {
            from: (...args) => mockStorageFrom(...args),
            listBuckets: jest.fn(),
            createBucket: jest.fn()
        }
    }
}));

const { supabaseAdmin } = require('../../src/config/supabase');
const storage = require('../../src/storage/screenshots');

describe('storage/screenshots', () => {
    beforeEach(() => {
        mockStorageFrom.mockReset();
        supabaseAdmin.storage.listBuckets.mockReset();
        supabaseAdmin.storage.createBucket.mockReset();
    });

    describe('bucket names and path layout', () => {
        it('exposes the two buckets the migration comment documents', () => {
            expect(storage.BUCKETS).toEqual({ BASELINES: 'baselines', INCIDENTS: 'incidents' });
        });

        it('does not repeat the bucket name inside the object path', () => {
            // The old code uploaded to bucket `screenshots` at path
            // `incidents/{ws}/{domain}/{ts}.png`. The bucket is now `incidents`,
            // so repeating it would produce incidents/incidents/...
            const path = storage.incidentPath('ws-1', 'dom-1', 1700000000000);
            expect(path).toBe('ws-1/dom-1/1700000000000.png');
            expect(path).not.toContain('incidents/');
        });

        it('lays baselines out the same way', () => {
            expect(storage.baselinePath('ws-1', 'dom-1', 42)).toBe('ws-1/dom-1/42.png');
        });
    });

    describe('uploadScreenshot', () => {
        it('uploads to the given bucket and returns the path', async () => {
            const upload = jest.fn().mockResolvedValue({ data: { path: 'p' }, error: null });
            mockStorageFrom.mockReturnValue({ upload });

            const result = await storage.uploadScreenshot(
                storage.BUCKETS.INCIDENTS, 'ws-1/dom-1/1.png', Buffer.from('png')
            );

            expect(mockStorageFrom).toHaveBeenCalledWith('incidents');
            expect(upload).toHaveBeenCalledWith(
                'ws-1/dom-1/1.png', expect.any(Buffer),
                expect.objectContaining({ contentType: 'image/png' })
            );
            expect(result).toEqual({ ok: true, path: 'ws-1/dom-1/1.png' });
        });

        it('reports an upload error instead of swallowing it', async () => {
            // processor.js:143 used to be a bare `catch {}`, so a total failure
            // left screenshot_url null and the check reported success.
            const upload = jest.fn().mockResolvedValue({
                data: null, error: { message: 'Bucket not found' }
            });
            mockStorageFrom.mockReturnValue({ upload });

            const result = await storage.uploadScreenshot(
                storage.BUCKETS.INCIDENTS, 'ws-1/dom-1/1.png', Buffer.from('png')
            );

            expect(result.ok).toBe(false);
            expect(result.path).toBeNull();
            expect(result.error).toMatch(/Bucket not found/);
        });

        it('reports a thrown error rather than propagating it', async () => {
            // A failed screenshot upload must never lose the incident — the
            // incident is the more important record.
            mockStorageFrom.mockReturnValue({
                upload: jest.fn().mockRejectedValue(new Error('socket hang up'))
            });

            const result = await storage.uploadScreenshot(
                storage.BUCKETS.INCIDENTS, 'ws-1/dom-1/1.png', Buffer.from('png')
            );

            expect(result.ok).toBe(false);
            expect(result.error).toMatch(/socket hang up/);
        });
    });

    describe('signPath', () => {
        it('creates a signed URL, never a public one', async () => {
            const createSignedUrl = jest.fn().mockResolvedValue({
                data: { signedUrl: 'https://example.test/signed' }, error: null
            });
            const getPublicUrl = jest.fn();
            mockStorageFrom.mockReturnValue({ createSignedUrl, getPublicUrl });

            const url = await storage.signPath(storage.BUCKETS.INCIDENTS, 'ws-1/dom-1/1.png');

            expect(url).toBe('https://example.test/signed');
            expect(createSignedUrl).toHaveBeenCalledWith('ws-1/dom-1/1.png', storage.SIGNED_URL_TTL);
            // getPublicUrl on a private bucket returns a URL that 400s on fetch.
            expect(getPublicUrl).not.toHaveBeenCalled();
        });

        it('returns null for a null path rather than calling storage', async () => {
            expect(await storage.signPath(storage.BUCKETS.INCIDENTS, null)).toBeNull();
            expect(mockStorageFrom).not.toHaveBeenCalled();
        });

        it('returns null when signing fails', async () => {
            mockStorageFrom.mockReturnValue({
                createSignedUrl: jest.fn().mockResolvedValue({
                    data: null, error: { message: 'Object not found' }
                })
            });
            expect(await storage.signPath(storage.BUCKETS.INCIDENTS, 'gone.png')).toBeNull();
        });

        it('uses a one-hour TTL', () => {
            expect(storage.SIGNED_URL_TTL).toBe(3600);
        });
    });

    describe('signPaths', () => {
        it('signs a whole list in one batched call', async () => {
            // A 25-row incident page must not become 25 signing round-trips.
            const createSignedUrls = jest.fn().mockResolvedValue({
                data: [
                    { path: 'a.png', signedUrl: 'https://example.test/a' },
                    { path: 'b.png', signedUrl: 'https://example.test/b' }
                ],
                error: null
            });
            mockStorageFrom.mockReturnValue({ createSignedUrls });

            const map = await storage.signPaths(storage.BUCKETS.INCIDENTS, ['a.png', 'b.png']);

            expect(createSignedUrls).toHaveBeenCalledTimes(1);
            expect(createSignedUrls).toHaveBeenCalledWith(['a.png', 'b.png'], storage.SIGNED_URL_TTL);
            expect(map).toEqual({
                'a.png': 'https://example.test/a',
                'b.png': 'https://example.test/b'
            });
        });

        it('skips nulls and duplicates without calling storage for them', async () => {
            const createSignedUrls = jest.fn().mockResolvedValue({
                data: [{ path: 'a.png', signedUrl: 'https://example.test/a' }], error: null
            });
            mockStorageFrom.mockReturnValue({ createSignedUrls });

            await storage.signPaths(storage.BUCKETS.INCIDENTS, ['a.png', null, 'a.png', undefined]);

            expect(createSignedUrls).toHaveBeenCalledWith(['a.png'], storage.SIGNED_URL_TTL);
        });

        it('returns an empty map for an empty list without calling storage', async () => {
            expect(await storage.signPaths(storage.BUCKETS.INCIDENTS, [])).toEqual({});
            expect(mockStorageFrom).not.toHaveBeenCalled();
        });

        it('returns an empty map when the batch call fails', async () => {
            mockStorageFrom.mockReturnValue({
                createSignedUrls: jest.fn().mockResolvedValue({
                    data: null, error: { message: 'nope' }
                })
            });
            expect(await storage.signPaths(storage.BUCKETS.INCIDENTS, ['a.png'])).toEqual({});
        });
    });

    describe('ensureBuckets', () => {
        it('creates both buckets, private, when neither exists', async () => {
            supabaseAdmin.storage.listBuckets.mockResolvedValue({ data: [], error: null });
            supabaseAdmin.storage.createBucket.mockResolvedValue({ data: {}, error: null });

            const result = await storage.ensureBuckets();

            expect(supabaseAdmin.storage.createBucket).toHaveBeenCalledWith('baselines',
                expect.objectContaining({ public: false, allowedMimeTypes: ['image/png', 'image/jpeg'] }));
            expect(supabaseAdmin.storage.createBucket).toHaveBeenCalledWith('incidents',
                expect.objectContaining({ public: false }));
            expect(result.created).toEqual(['baselines', 'incidents']);
            expect(result.ok).toBe(true);
        });

        it('is idempotent — skips buckets that already exist', async () => {
            supabaseAdmin.storage.listBuckets.mockResolvedValue({
                data: [{ name: 'baselines' }, { name: 'incidents' }], error: null
            });

            const result = await storage.ensureBuckets();

            expect(supabaseAdmin.storage.createBucket).not.toHaveBeenCalled();
            expect(result).toEqual({ ok: true, created: [], existing: ['baselines', 'incidents'] });
        });

        it('reports failure without throwing when the bucket cannot be created', async () => {
            supabaseAdmin.storage.listBuckets.mockResolvedValue({ data: [], error: null });
            supabaseAdmin.storage.createBucket.mockResolvedValue({
                data: null, error: { message: 'permission denied' }
            });

            const result = await storage.ensureBuckets();

            expect(result.ok).toBe(false);
            expect(result.errors.join(' ')).toMatch(/permission denied/);
        });

        it('reports failure when the bucket list cannot be read', async () => {
            supabaseAdmin.storage.listBuckets.mockResolvedValue({
                data: null, error: { message: 'storage unreachable' }
            });

            const result = await storage.ensureBuckets();

            expect(result.ok).toBe(false);
            expect(result.errors.join(' ')).toMatch(/storage unreachable/);
        });
    });
});
