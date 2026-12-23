FROM node:20-alpine AS base
RUN npm install -g pnpm@12.30.1

FROM base AS deps
WORKDIR /app
# Copy workspace config and all package manifests for dep install
COPY pnpm-workspace.yaml turbo.json tsconfig.base.json package.json pnpm-lock.yaml ./
COPY .npmrc* ./
COPY packages/db/package.json ./packages/db/
COPY packages/services/package.json ./packages/services/
COPY apps/mcp-server/package.json ./apps/mcp-server/
# Install ALL deps (including devDeps for build tools like tsc, prisma)
RUN pnpm install --frozen-lockfile

FROM base AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY --from=deps /app/packages/db/node_modules ./packages/db/node_modules
COPY --from=deps /app/packages/services/node_modules ./packages/services/node_modules
COPY --from=deps /app/apps/mcp-server/node_modules ./apps/mcp-server/node_modules
COPY . .
# Generate Prisma client
RUN cd packages/db && npx prisma generate
# Compile the MCP server
RUN cd apps/mcp-server && npx tsc --project tsconfig.json

FROM node:20-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
# Compiled output
COPY --from=builder /app/apps/mcp-server/dist ./apps/mcp-server/dist
# Runtime node_modules (workspace packages included)
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/packages/db/node_modules ./packages/db/node_modules
COPY --from=builder /app/packages/services/node_modules ./packages/services/node_modules
COPY --from=builder /app/apps/mcp-server/node_modules ./apps/mcp-server/node_modules
# Prisma schema (needed at runtime for query engine resolution)
COPY --from=builder /app/packages/db/prisma ./packages/db/prisma
EXPOSE 3001
CMD ["node", "apps/mcp-server/dist/index.js"]
