# ── Stage 1: Build static assets ──
FROM node:22-alpine AS build
WORKDIR /app

COPY package.json package-lock.json* ./
RUN npm ci && npm cache clean --force

ARG VITE_SUPABASE_URL
ARG VITE_SUPABASE_ANON_KEY
ENV VITE_SUPABASE_URL=$VITE_SUPABASE_URL
ENV VITE_SUPABASE_ANON_KEY=$VITE_SUPABASE_ANON_KEY
# Bare hostname of the app itself (no scheme/port) — the SPA uses it to tell
# "served from the app host" from "served on a custom status-page domain".
ARG VITE_APP_DOMAIN
ENV VITE_APP_DOMAIN=$VITE_APP_DOMAIN

COPY . .
RUN npm run build

# ── Stage 2: Serve with Nginx ──
FROM nginx:1.27-alpine AS runtime

# Remove default config
RUN rm /etc/nginx/conf.d/default.conf

# SPA-friendly nginx config: try files, then fallback to index.html
COPY --from=build /app/dist /usr/share/nginx/html

# Nginx config lives in its own file rather than a heredoc in the Dockerfile:
# BuildKit parses a RUN << 'EOF' heredoc line-by-line as Dockerfile
# instructions, so `server {` is read as "unknown instruction: server" and the
# build fails. The classic builder tolerated it, which is why this only broke
# in CI (GitHub Actions uses BuildKit by default). See frontend/nginx.conf.
COPY nginx.conf /etc/nginx/conf.d/default.conf

EXPOSE 80

HEALTHCHECK --interval=30s --timeout=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1:80/ || exit 1
