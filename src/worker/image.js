'use strict';

// ============================================================================
// Screenshot decoding
// ----------------------------------------------------------------------------
// computeHash consumes raw RGBA pixels, but Puppeteer hands back a PNG-encoded
// buffer. Passing the PNG straight through made every screenshot hash garbage:
// the native addon rejected the short buffer outright, and the JS fallback read
// PNG container bytes as pixel data, so nothing ever compared as defaced.
// This decoder is the single point where encoded screenshots become pixels, and
// callers must hash the width/height returned here — the capture clip can be
// shorter than the requested viewport, so nominal dimensions are not the real
// ones.
// ============================================================================

const PNG = require('png-js');
const { logger } = require('../config/logger');

const log = logger.child({ component: 'image' });

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const IEND_TYPE = Buffer.from('IEND', 'ascii');

/**
 * Decode a PNG buffer to raw RGBA pixels.
 *
 * @param {Buffer} pngBuffer — PNG-encoded image (e.g. from page.screenshot)
 * @returns {Promise<{rgba: Buffer, width: number, height: number}>}
 * @throws when the buffer is not a complete, decodable PNG — always as a
 *   rejection. One residual gap: a corrupt IDAT with a present IEND throws
 *   inside png-js's zlib callback and lands as an uncaught exception (absorbed
 *   by the worker's process-level handler at the cost of one garbled check).
 */
async function decodePngToRgba(pngBuffer) {
    if (!Buffer.isBuffer(pngBuffer) || pngBuffer.length < 8
        || !pngBuffer.subarray(0, 8).equals(PNG_SIGNATURE)) {
        throw new Error('Not a PNG buffer');
    }

    // png-js surfaces inflate errors by throwing inside zlib's callback, which
    // escapes the promise chain and lands as an uncaught exception. A truncated
    // PNG has no IEND chunk, so reject those before decode instead.
    if (pngBuffer.indexOf(IEND_TYPE) === -1) {
        throw new Error('Truncated PNG (no IEND chunk)');
    }

    const png = new PNG(pngBuffer);
    const { width, height } = png;

    if (!width || !height) {
        throw new Error('PNG header has no dimensions');
    }

    return new Promise((resolve, reject) => {
        // Ceiling for a wedged inflate: fail the check loudly rather than hold
        // a concurrency slot forever.
        const timer = setTimeout(() => reject(new Error('PNG decode timed out')), 5000);
        png.decode((rgba) => {
            clearTimeout(timer);
            if (!rgba || rgba.length !== width * height * 4) {
                reject(new Error(`PNG decoded to unexpected size (${rgba ? rgba.length : 'null'} bytes for ${width}x${height})`));
                return;
            }
            resolve({ rgba: Buffer.isBuffer(rgba) ? rgba : Buffer.from(rgba), width, height });
        });
    }).catch((err) => {
        log.error({ err }, 'Screenshot decode failed');
        throw err;
    });
}

module.exports = { decodePngToRgba };
