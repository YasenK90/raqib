// ============================================================================
// PERCEPTUAL HASH ENGINE — C++ Native Addon (N-API)
//
// Implements Average Hash (aHash) for fast visual similarity detection.
// Used to compare baseline screenshots against current state to detect
// defacement (>40% variance).
//
// Build: cd src/native && node-gyp configure build
// ============================================================================

#include <napi.h>
#include <cstdint>
#include <cstring>
#include <cmath>
#include <algorithm>
#include <vector>

// ── Minimal PNG decoder for raw pixel extraction ────────────────────────────
// We only need grayscale pixel data from PNG screenshots.
// For production, link against libpng or stb_image. This implementation
// works with raw RGBA buffers passed from Node.js.

namespace hasher {

/**
 * Simple bilinear downscale of an RGBA buffer to 8x8 grayscale.
 * Input: raw RGBA pixel buffer (width * height * 4 bytes)
 * Output: 64 grayscale values (8x8)
 */
static void downscaleToGray8x8(
    const uint8_t* rgba,
    uint32_t srcWidth,
    uint32_t srcHeight,
    uint8_t out[64]
) {
    const double xRatio = static_cast<double>(srcWidth) / 8.0;
    const double yRatio = static_cast<double>(srcHeight) / 8.0;

    for (int y = 0; y < 8; y++) {
        for (int x = 0; x < 8; x++) {
            // Sample the center of each 8x8 block
            const uint32_t srcX = static_cast<uint32_t>(x * xRatio + xRatio / 2.0);
            const uint32_t srcY = static_cast<uint32_t>(y * yRatio + yRatio / 2.0);

            // Clamp to source boundaries
            const uint32_t sx = std::min(srcX, srcWidth - 1);
            const uint32_t sy = std::min(srcY, srcHeight - 1);

            const size_t idx = (sy * srcWidth + sx) * 4;

            // ITU-R BT.601 luma coefficients
            const double gray = 0.299 * rgba[idx]       // R
                              + 0.587 * rgba[idx + 1]   // G
                              + 0.114 * rgba[idx + 2];   // B

            out[y * 8 + x] = static_cast<uint8_t>(std::round(gray));
        }
    }
}

/**
 * Compute a 64-bit Average Hash from an RGBA pixel buffer.
 *
 * Algorithm:
 * 1. Downscale to 8x8 grayscale
 * 2. Compute mean pixel value
 * 3. Each bit = 1 if pixel > mean, else 0
 *
 * @param rgba  — Raw RGBA pixel buffer
 * @param width — Image width in pixels
 * @param height — Image height in pixels
 * @returns 64-bit hash as uint64_t
 */
static uint64_t computeAverageHash(
    const uint8_t* rgba,
    uint32_t width,
    uint32_t height
) {
    uint8_t gray[64];
    downscaleToGray8x8(rgba, width, height, gray);

    // Compute mean
    uint32_t sum = 0;
    for (int i = 0; i < 64; i++) {
        sum += gray[i];
    }
    const uint8_t mean = static_cast<uint8_t>(sum / 64);

    // Generate hash: 1 bit per pixel
    uint64_t hash = 0;
    for (int i = 0; i < 64; i++) {
        if (gray[i] > mean) {
            hash |= (1ULL << i);
        }
    }

    return hash;
}

/**
 * Compute Hamming distance between two 64-bit hashes.
 * @returns Number of differing bits (0-64)
 */
static int hammingDistance(uint64_t a, uint64_t b) {
    uint64_t xorResult = a ^ b;
    int count = 0;

    // Brian Kernighan's bit counting
    while (xorResult) {
        xorResult &= (xorResult - 1);
        count++;
    }

    return count;
}

/**
 * Convert Hamming distance to a variance percentage (0.0 - 100.0).
 */
static double variancePercent(int distance) {
    return (static_cast<double>(distance) / 64.0) * 100.0;
}

// ============================================================================
// N-API BINDINGS
// ============================================================================

/**
 * computeHash(rgbaBuffer: Buffer, width: number, height: number) → string
 *
 * Takes a raw RGBA pixel buffer and returns the 64-bit hash as a hex string.
 */
Napi::Value ComputeHash(const Napi::CallbackInfo& info) {
    Napi::Env env = info.Env();

    if (info.Length() < 3) {
        Napi::TypeError::New(env, "Expected 3 arguments: (buffer, width, height)")
            .ThrowAsJavaScriptException();
        return env.Null();
    }

    if (!info[0].IsBuffer()) {
        Napi::TypeError::New(env, "First argument must be a Buffer")
            .ThrowAsJavaScriptException();
        return env.Null();
    }

    Napi::Buffer<uint8_t> buffer = info[0].As<Napi::Buffer<uint8_t>>();
    uint32_t width = info[1].As<Napi::Number>().Uint32Value();
    uint32_t height = info[2].As<Napi::Number>().Uint32Value();

    // Validate buffer size
    size_t expectedSize = static_cast<size_t>(width) * height * 4;
    if (buffer.Length() < expectedSize) {
        Napi::RangeError::New(env,
            "Buffer too small for specified dimensions (expected " +
            std::to_string(expectedSize) + " bytes, got " +
            std::to_string(buffer.Length()) + ")")
            .ThrowAsJavaScriptException();
        return env.Null();
    }

    uint64_t hash = computeAverageHash(buffer.Data(), width, height);

    // Return as 16-char hex string
    char hexStr[17];
    snprintf(hexStr, sizeof(hexStr), "%016llx", (unsigned long long)hash);

    return Napi::String::New(env, hexStr);
}

/**
 * compareHashes(hashA: string, hashB: string) → { distance, variance, isDefaced }
 *
 * Compares two hex hash strings and returns the Hamming distance,
 * variance percentage, and whether the threshold is exceeded.
 */
Napi::Value CompareHashes(const Napi::CallbackInfo& info) {
    Napi::Env env = info.Env();

    if (info.Length() < 2) {
        Napi::TypeError::New(env, "Expected 2 arguments: (hashA, hashB)")
            .ThrowAsJavaScriptException();
        return env.Null();
    }

    std::string hashAStr = info[0].As<Napi::String>().Utf8Value();
    std::string hashBStr = info[1].As<Napi::String>().Utf8Value();

    // Optional threshold argument (defaults to 40%)
    double threshold = 40.0;
    if (info.Length() >= 3 && info[2].IsNumber()) {
        threshold = info[2].As<Napi::Number>().DoubleValue();
    }

    uint64_t hashA = strtoull(hashAStr.c_str(), nullptr, 16);
    uint64_t hashB = strtoull(hashBStr.c_str(), nullptr, 16);

    int distance = hammingDistance(hashA, hashB);
    double variance = variancePercent(distance);

    Napi::Object result = Napi::Object::New(env);
    result.Set("distance", Napi::Number::New(env, distance));
    result.Set("variance", Napi::Number::New(env, variance));
    result.Set("isDefaced", Napi::Boolean::New(env, variance > threshold));

    return result;
}

/**
 * Module initialisation — register exported functions.
 */
Napi::Object Init(Napi::Env env, Napi::Object exports) {
    exports.Set("computeHash", Napi::Function::New(env, ComputeHash));
    exports.Set("compareHashes", Napi::Function::New(env, CompareHashes));
    return exports;
}

NODE_API_MODULE(hasher, Init)

}  // namespace hasher
