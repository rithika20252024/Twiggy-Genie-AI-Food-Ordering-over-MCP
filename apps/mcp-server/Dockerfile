FROM node:20-alpine AS base
RUN npm install -g pnpm

FROM base AS deps
WORKDIR /app
COPY pnpm-workspace.yaml turbo.json tsconfig.base.json package.json pnpm-lock.yaml .npmrc* ./
COPY packages/db/package.json ./packages/db/
COPY packages/services/package.json ./packages/services/
COPY apps/mcp-server/package.json ./apps/mcp-server/
RUN pnpm install --frozen-lockfile

FROM base AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY --from=deps /app/packages/db/node_modules ./packages/db/node_modules
COPY --from=deps /app/packages/services/node_modules ./packages/services/node_modules
COPY --from=deps /app/apps/mcp-server/node_modules ./apps/mcp-server/node_modules
COPY . .
RUN cd packages/db && npx prisma generate
RUN cd apps/mcp-server && npx tsc

FROM node:20-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
COPY --from=builder /app/apps/mcp-server/dist ./apps/mcp-server/dist
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/packages/db/node_modules ./packages/db/node_modules
EXPOSE 3001
CMD ["node", "apps/mcp-server/dist/index.js"]
