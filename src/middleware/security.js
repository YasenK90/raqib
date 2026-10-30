'use strict';

const helmet = require('helmet');
const cors = require('cors');

/**
 * Strict Content Security Policy via Helmet.
 * Blocks inline scripts, eval, and all external sources not explicitly whitelisted.
 */
function helmetMiddleware() {
    return helmet({
        contentSecurityPolicy: {
            directives: {
                defaultSrc: ["'self'"],
                // Strict: no inline scripts anywhere. The SPA's pre-paint
                // theme boot is a same-origin file (frontend/public/
                // theme-boot.js) — guard tests assert both sides of that.
                scriptSrc: ["'self'"],
                styleSrc: ["'self'"],
                imgSrc: ["'self'", 'data:'],
                connectSrc: ["'self'"],
                fontSrc: ["'self'"],
                objectSrc: ["'none'"],
                mediaSrc: ["'none'"],
                frameSrc: ["'none'"],
                baseUri: ["'self'"],
                formAction: ["'self'"],
                frameAncestors: ["'none'"],
                upgradeInsecureRequests: []
            }
        },
        crossOriginEmbedderPolicy: true,
        crossOriginOpenerPolicy: { policy: 'same-origin' },
        crossOriginResourcePolicy: { policy: 'same-origin' },
        hsts: { maxAge: 31536000, includeSubDomains: true, preload: true },
        noSniff: true,
        referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
        xssFilter: true
    });
}

/**
 * Strict CORS — only explicitly listed frontend URLs are allowed.
 * FRONTEND_URL is the primary origin; FRONTEND_DEV_URL is an optional
 * secondary origin for local Vite dev server (e.g. http://localhost:5173).
 * Wildcard (*) origins are strictly forbidden.
 */
function corsMiddleware() {
    const primary = process.env.FRONTEND_URL;

    if (!primary || primary === '*') {
        throw new Error(
            '[Security] FRONTEND_URL must be set to a specific origin. Wildcard (*) is forbidden.'
        );
    }

    const allowedOrigins = [primary];
    if (process.env.FRONTEND_DEV_URL) {
        allowedOrigins.push(process.env.FRONTEND_DEV_URL);
    }

    return cors({
        origin: (origin, callback) => {
            // Allow requests with no origin (server-to-server, curl, mobile apps)
            if (!origin) return callback(null, true);

            if (allowedOrigins.includes(origin)) {
                return callback(null, true);
            }

            callback(new Error(`CORS blocked: origin "${origin}" is not allowed.`));
        },
        credentials: true,
        methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
        allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', 'X-Workspace-Id'],
        exposedHeaders: ['X-RateLimit-Limit', 'X-RateLimit-Remaining', 'X-RateLimit-Reset'],
        maxAge: 86400   // 24h preflight cache
    });
}

module.exports = { helmetMiddleware, corsMiddleware };
