# ── Stage 1: Install dependencies ──
FROM node:22-alpine AS deps
WORKDIR /app

# Puppeteer needs Chromium + deps
RUN apk add --no-cache \
    chromium \
    nss \
    freetype \
    harfbuzz \
    ca-certificates \
    ttf-freefont

ENV PUPPETEER_SKIP_CHROMIUM_DOWNLOAD=true
ENV PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium-browser

COPY package.json package-lock.json* ./
RUN npm ci --omit=dev && npm cache clean --force

# ── Stage 2: Production image ──
FROM node:22-alpine AS runtime
WORKDIR /app

RUN apk add --no-cache \
    chromium \
    nss \
    freetype \
    harfbuzz \
    ca-certificates \
    ttf-freefont \
    curl

ENV PUPPETEER_SKIP_CHROMIUM_DOWNLOAD=true
ENV PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium-browser
ENV NODE_ENV=production

# Non-root user
RUN addgroup -g 1001 -S sentinel && adduser -S sentinel -u 1001 -G sentinel

# Copy deps + source
COPY --from=deps --chown=sentinel:sentinel /app/node_modules ./node_modules
COPY --chown=sentinel:sentinel package.json ./
COPY --chown=sentinel:sentinel server.js ./
COPY --chown=sentinel:sentinel src/ ./src/

USER sentinel
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=10s --start-period=10s --retries=3 \
  CMD curl -f http://localhost:3000/health || exit 1

CMD ["node", "server.js"]
