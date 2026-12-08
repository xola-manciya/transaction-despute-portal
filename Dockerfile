# ── Stage 1: deps ─────────────────────────────────────────────────────────────
# Install all workspace dependencies once; both build stages inherit from here.
# H-08: Node 20 reached EOL in April 2026 — use the current LTS (22)
FROM node:22-alpine AS deps

WORKDIR /app

# Enable pnpm via corepack
RUN corepack enable && corepack prepare pnpm@latest --activate

# Copy workspace manifests (layer-cached until manifests change)
COPY package.json pnpm-lock.yaml* pnpm-workspace.yaml ./
COPY apps/api/package.json ./apps/api/
COPY apps/web/package.json ./apps/web/
COPY packages/ ./packages/

# Install all dependencies (dev + prod) for the full workspace
RUN pnpm install --frozen-lockfile

# ── Stage 2: build-api ────────────────────────────────────────────────────────
FROM deps AS build-api

# Copy API source
COPY apps/api/ ./apps/api/

WORKDIR /app/apps/api
RUN pnpm build

# ── Stage 3: build-web ────────────────────────────────────────────────────────
FROM deps AS build-web

# Copy web source
COPY apps/web/ ./apps/web/

WORKDIR /app/apps/web
RUN pnpm build

# ── Stage 4: api-prod ─────────────────────────────────────────────────────────
# Minimal production API image: only compiled JS + production node_modules.
FROM node:22-alpine AS api-prod

WORKDIR /app

RUN corepack enable && corepack prepare pnpm@latest --activate

# Copy workspace manifests for a production-only install
COPY package.json pnpm-lock.yaml* pnpm-workspace.yaml ./
COPY apps/api/package.json ./apps/api/
COPY packages/ ./packages/

# Install production dependencies only
RUN pnpm install --frozen-lockfile --filter api --prod

# Copy compiled output from the build stage
COPY --from=build-api /app/apps/api/dist ./apps/api/dist

WORKDIR /app/apps/api

RUN chown -R node:node /app
USER node

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD wget -qO- http://localhost:3000/health || exit 1

CMD ["node", "dist/server.js"]

# ── Stage 5: web-prod ─────────────────────────────────────────────────────────
# Minimal nginx image: only the Vite output + SPA routing config.
FROM nginx:alpine AS web-prod

# Copy the Vite build output
COPY --from=build-web /app/apps/web/dist /usr/share/nginx/html

# Copy nginx SPA routing config (serves index.html for all unknown routes)
COPY nginx.conf /etc/nginx/conf.d/default.conf

EXPOSE 80

CMD ["nginx", "-g", "daemon off;"]
