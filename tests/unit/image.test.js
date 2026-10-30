'use strict';

// ============================================================================
// Screenshot decode + perceptual hash, end to end on a real PNG
// ----------------------------------------------------------------------------
// The regression this pins: computeHash consumes raw RGBA pixels, and for a
// year the PNG-encoded screenshot went in unchanged — the native addon rejected
// the short buffer, the JS fallback hashed PNG container bytes, and every
// domain compared healthy forever. A mock of computeHash hid all of it.
// These tests encode genuine PNGs (the same RGBA color type Chromium's
// page.screenshot emits), decode them, and hash them with the real hasher.
// ============================================================================

const zlib = require('zlib');
const { decodePngToRgba } = require('../../src/worker/image');
const { computeHash, compareHashes } = require('../../src/native/index');

// ── Minimal PNG encoder (filter 0 scanlines, 8-bit RGBA) ────────────────────

const CRC_TABLE = (() => {
    const table = new Int32Array(256);
    for (let n = 0; n < 256; n++) {
        let c = n;
        for (let k = 0; k < 8; k++) {
            c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
        }
        table[n] = c;
    }
    return table;
})();

function crc32(buf) {
    let c = -1;
    for (let i = 0; i < buf.length; i++) {
        c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
    }
    return (c ^ -1) >>> 0;
}

function chunk(type, data) {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([len, body, crc]);
}

function encodePng(width, height, rgba) {
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(width, 0);
    ihdr.writeUInt32BE(height, 4);
    ihdr[8] = 8;   // bit depth
    ihdr[9] = 6;   // color type RGBA
    ihdr[10] = 0;  // compression
    ihdr[11] = 0;  // filter
    ihdr[12] = 0;  // interlace

    const stride = width * 4;
    const raw = Buffer.alloc((stride + 1) * height);
    for (let y = 0; y < height; y++) {
        raw[y * (stride + 1)] = 0; // filter: None
        rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
    }

    return Buffer.concat([
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        chunk('IHDR', ihdr),
        chunk('IDAT', zlib.deflateSync(raw)),
        chunk('IEND', Buffer.alloc(0))
    ]);
}

// Left half black, right half white — hash bits set only on the right columns.
const W = 64;
const H = 64;

function verticalSplitImage(leftWhite) {
    const rgba = Buffer.alloc(W * H * 4);
    for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
            const v = (x < W / 2) === leftWhite ? 255 : 0;
            const i = (y * W + x) * 4;
            rgba[i] = v; rgba[i + 1] = v; rgba[i + 2] = v; rgba[i + 3] = 255;
        }
    }
    return rgba;
}

describe('decodePngToRgba + computeHash (real pipeline)', () => {
    it('round-trips exact pixel values', async () => {
        const original = verticalSplitImage(true);
        const { rgba, width, height } = await decodePngToRgba(encodePng(W, H, original));

        expect(width).toBe(W);
        expect(height).toBe(H);
        expect(rgba.equals(original)).toBe(true);
    });

    it('hashes two identical screenshots to distance 0', async () => {
        const png = encodePng(W, H, verticalSplitImage(true));
        const a = await decodePngToRgba(png);
        const b = await decodePngToRgba(png);

        const hashA = computeHash(a.rgba, a.width, a.height);
        const hashB = computeHash(b.rgba, b.width, b.height);

        expect(hashA).toMatch(/^[0-9a-f]{16}$/);
        expect(compareHashes(hashA, hashB, 40)).toEqual(
            expect.objectContaining({ distance: 0, variance: 0, isDefaced: false })
        );
    });

    it('hashes an inverted screenshot past the defacement threshold', async () => {
        const normal = await decodePngToRgba(encodePng(W, H, verticalSplitImage(true)));
        const defaced = await decodePngToRgba(encodePng(W, H, verticalSplitImage(false)));

        const hashA = computeHash(normal.rgba, normal.width, normal.height);
        const hashB = computeHash(defaced.rgba, defaced.width, defaced.height);

        const comparison = compareHashes(hashA, hashB, 40);
        expect(comparison.distance).toBeGreaterThan(0);
        expect(comparison.isDefaced).toBe(true);
    });

    it('rejects non-PNG buffers', async () => {
        await expect(decodePngToRgba(Buffer.from('png'))).rejects.toThrow('Not a PNG buffer');
    });

    it('rejects a truncated PNG', async () => {
        const png = encodePng(W, H, verticalSplitImage(true));
        await expect(decodePngToRgba(png.subarray(0, png.length - 12))).rejects.toThrow('Truncated PNG');
    });
});
