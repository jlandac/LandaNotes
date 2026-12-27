FROM node:24-slim AS builder

WORKDIR /app

# Copy workspace manifests first for Docker layer caching
COPY package.json package-lock.json* tsconfig.base.json ./
COPY packages/core/package.json packages/core/tsconfig.json ./packages/core/
COPY apps/server/package.json apps/server/tsconfig.json ./apps/server/
COPY apps/mcp/package.json apps/mcp/tsconfig.json ./apps/mcp/
COPY apps/web/package.json apps/web/tsconfig.json ./apps/web/
COPY apps/desktop/package.json ./apps/desktop/

RUN npm ci || npm install

# Copy source code and build all packages
COPY packages ./packages
COPY apps ./apps

RUN npm run build

# Production runtime stage
FROM node:24-slim AS runner

WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3001
ENV LANDA_VAULT_PATH=/data/vault
ENV LANDA_WEB_DIST=/app/apps/web/dist

COPY --from=builder /app/package.json /app/package-lock.json* ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/packages/core/package.json ./packages/core/
COPY --from=builder /app/packages/core/dist ./packages/core/dist
COPY --from=builder /app/apps/server/package.json ./apps/server/
COPY --from=builder /app/apps/server/dist ./apps/server/dist
COPY --from=builder /app/apps/mcp/package.json ./apps/mcp/
COPY --from=builder /app/apps/mcp/dist ./apps/mcp/dist
COPY --from=builder /app/apps/web/dist ./apps/web/dist

RUN mkdir -p /data/vault

EXPOSE 3001

CMD ["node", "apps/server/dist/index.js"]
