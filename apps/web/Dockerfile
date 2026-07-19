# Build context is the REPO ROOT. The web app imports @workspace/ui and the
# shared configs through pnpm workspace links, so a context of apps/web alone
# cannot resolve them.
FROM node:22-alpine AS base
RUN corepack enable

# ---------------------------------------------------------------- deps
FROM base AS deps
WORKDIR /repo

# Only the manifests first. A change to application source then reuses this
# layer instead of resolving and downloading the whole tree again.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml turbo.json ./
COPY apps/web/package.json ./apps/web/
COPY packages/ui/package.json ./packages/ui/
COPY packages/eslint-config/package.json ./packages/eslint-config/
COPY packages/typescript-config/package.json ./packages/typescript-config/

RUN pnpm install --frozen-lockfile

# ---------------------------------------------------------------- build
FROM base AS builder
WORKDIR /repo
COPY --from=deps /repo/node_modules ./node_modules
COPY --from=deps /repo/apps/web/node_modules ./apps/web/node_modules
COPY --from=deps /repo/packages/ui/node_modules ./packages/ui/node_modules
COPY . .

# NEXT_PUBLIC_* is inlined at build time, not read at runtime. Setting it in
# Coolify's runtime environment alone would leave the browser calling
# localhost:8000 -- so it is passed as a build arg and must be marked as a
# BUILD variable in Coolify, not just a runtime one.
ARG NEXT_PUBLIC_API_URL
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL

ENV NEXT_TELEMETRY_DISABLED=1
RUN pnpm --filter web build

# ---------------------------------------------------------------- runtime
FROM base AS runner
WORKDIR /app

ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0

RUN addgroup -g 10001 -S nodejs && adduser -u 10001 -S nextjs -G nodejs

# The standalone output already contains the server and its reachable
# dependencies. static/ and public/ are not included in it and must be copied
# separately, or the app serves HTML with no CSS or JS.
COPY --from=builder --chown=nextjs:nodejs /repo/apps/web/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /repo/apps/web/.next/static ./apps/web/.next/static
COPY --from=builder --chown=nextjs:nodejs /repo/apps/web/public ./apps/web/public

USER nextjs
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
    CMD node -e "require('http').get('http://127.0.0.1:3000/',r=>process.exit(r.statusCode<500?0:1)).on('error',()=>process.exit(1))"

# standalone preserves the workspace layout, so the server sits under its
# original path rather than at the root.
CMD ["node", "apps/web/server.js"]
