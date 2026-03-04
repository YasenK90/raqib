'use strict';

const path = require('path');

let hasherAddon;

try {
    // Attempt to load the compiled native addon
    hasherAddon = require(path.join(__dirname, 'build', 'Release', 'hasher.node'));
} catch {
    try {
        hasherAddon = require(path.join(__dirname, 'build', 'Debug', 'hasher.node'));
    } catch (err) {
        console.error(
            '[Native Hasher] ⚠ Failed to load C++ addon. ' +
            'Run: cd src/native && node-gyp configure build\n' +
            `Error: ${err.message}`
        );
        // Provide a JS fallback so the app doesn't crash during development
        hasherAddon = null;
    }
}

/**
 * Compute a perceptual hash from an RGBA pixel buffer.
 *
 * @param {Buffer} rgbaBuffer — Raw RGBA pixel data
 * @param {number} width — Image width in pixels
 * @param {number} height — Image height in pixels
 * @returns {string} 16-char hex string representing the 64-bit hash
 */
function computeHash(rgbaBuffer, width, height) {
    if (hasherAddon) {
        return hasherAddon.computeHash(rgbaBuffer, width, height);
    }

    // ── JS fallback (slower, for development only) ──────────────────────
    console.warn('[Native Hasher] Using JS fallback — performance will be degraded.');
    return jsFallbackHash(rgbaBuffer, width, height);
}

/**
 * Compare two perceptual hashes.
 *
 * @param {string} hashA — 16-char hex hash
 * @param {string} hashB — 16-char hex hash
 * @param {number} [threshold=40] — Defacement threshold percentage
 * @returns {{ distance: number, variance: number, isDefaced: boolean }}
 */
function compareHashes(hashA, hashB, threshold = 40) {
    if (hasherAddon) {
        return hasherAddon.compareHashes(hashA, hashB, threshold);
    }

    // ── JS fallback ─────────────────────────────────────────────────────
    const a = BigInt(`0x${hashA}`);
    const b = BigInt(`0x${hashB}`);
    let xor = a ^ b;
    let distance = 0;

    while (xor > 0n) {
        xor &= (xor - 1n);
        distance++;
    }

    const variance = (distance / 64) * 100;
    return { distance, variance, isDefaced: variance > threshold };
}

// ── JS fallback implementation of average hash ──────────────────────────────
function jsFallbackHash(rgba, width, height) {
    const gray = new Uint8Array(64);
    const xRatio = width / 8;
    const yRatio = height / 8;

    for (let y = 0; y < 8; y++) {
        for (let x = 0; x < 8; x++) {
            const sx = Math.min(Math.floor(x * xRatio + xRatio / 2), width - 1);
            const sy = Math.min(Math.floor(y * yRatio + yRatio / 2), height - 1);
            const idx = (sy * width + sx) * 4;

            gray[y * 8 + x] = Math.round(
                0.299 * rgba[idx] + 0.587 * rgba[idx + 1] + 0.114 * rgba[idx + 2]
            );
        }
    }

    const mean = gray.reduce((s, v) => s + v, 0) / 64;
    let hash = 0n;

    for (let i = 0; i < 64; i++) {
        if (gray[i] > mean) {
            hash |= (1n << BigInt(i));
        }
    }

    return hash.toString(16).padStart(16, '0');
}

module.exports = { computeHash, compareHashes };
