# ── Stage 1: Builder ─────────────────────────────────────────────────────────
FROM node:20-alpine AS builder

WORKDIR /app

# Pin pnpm to avoid pnpm@latest behavior changes
RUN corepack enable && corepack prepare pnpm@10.25.0 --activate

# Copy workspace manifests
COPY .npmrc package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json ./apps/api/
COPY packages/tsconfig-base/package.json ./packages/tsconfig-base/
COPY packages/shared/package.json ./packages/shared/

# --node-linker=hoisted puts every package in node_modules directly (like npm)
# so binaries like tsc land where Node.js expects them
RUN pnpm install --frozen-lockfile --node-linker=hoisted

# Copy source after install (preserves install cache layer)
COPY apps/api/ ./apps/api/
COPY packages/ ./packages/

# Build from workspace root
RUN node_modules/.bin/tsc --project apps/api/tsconfig.json

# ── Stage 2: Runtime ─────────────────────────────────────────────────────────
FROM node:20-alpine AS runtime

WORKDIR /app

RUN corepack enable && corepack prepare pnpm@10.25.0 --activate

COPY .npmrc package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json ./apps/api/
COPY packages/tsconfig-base/package.json ./packages/tsconfig-base/
COPY packages/shared/package.json ./packages/shared/

RUN pnpm install --frozen-lockfile --node-linker=hoisted --prod

COPY --from=builder /app/apps/api/dist ./apps/api/dist

WORKDIR /app/apps/api
EXPOSE 3000

CMD ["node", "dist/server.js"]
