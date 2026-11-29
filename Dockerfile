# ── Stage 1: Install dependencies + build the native hasher ──
FROM node:22-alpine AS deps
WORKDIR /app

# Build tools for node-gyp (the C++ perceptual hasher)
RUN apk add --no-cache \
    chromium \
    nss \
    freetype \
    harfbuzz \
    ca-certificates \
    ttf-freefont \
    make \
    g++ \
    python3

ENV PUPPETEER_SKIP_CHROMIUM_DOWNLOAD=true
ENV PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium-browser

COPY package.json package-lock.json* ./
COPY src/native/ ./src/native/

# Full install first so node-gyp (devDependency) is available, build the addon,
# then prune devDependencies so the image ships lean. The addon must be built in
# this stage: musl binaries built at deploy time are the only ones that match the
# runtime image.
RUN npm ci && cd src/native && npx node-gyp configure build && npm prune --omit=dev && npm cache clean --force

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
RUN addgroup -g 1001 -S raqib && adduser -S raqib -u 1001 -G raqib

# Copy deps + the built addon + source
COPY --from=deps --chown=raqib:raqib /app/node_modules ./node_modules
COPY --from=deps --chown=raqib:raqib /app/src/native/build/Release/hasher.node /app/src/native/build/Release/hasher.node
COPY --chown=raqib:raqib package.json ./
COPY --chown=raqib:raqib server.js ./
COPY --chown=raqib:raqib src/ ./src/
# Report fonts — the weekly PDF inlines them as data: URIs
COPY --chown=raqib:raqib fonts/ ./fonts/

USER raqib
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=10s --start-period=10s --retries=3 \
  CMD curl -f http://localhost:3000/health || exit 1

CMD ["node", "server.js"]
