FROM node:26.12.1-alpine AS base
ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME/bin:$PNPM_HOME:$PATH"
RUN apk add --no-cache libc6-compat && \
    npm install --global pnpm@12.26.0 && \
    pnpm install turbo@2.11.10 --global

FROM base AS builder
WORKDIR /usr/src/app
COPY . .
RUN turbo prune bot --docker

FROM base AS installer
WORKDIR /usr/src/app
COPY .gitignore turbo.json ./
COPY --from=builder /usr/src/app/out/json/ .
COPY --from=builder /usr/src/app/out/pnpm-lock.yaml ./pnpm-lock.yaml
COPY --from=builder /usr/src/app/out/pnpm-workspace.yaml ./pnpm-workspace.yaml
RUN pnpm install --frozen-lockfile
COPY --from=builder /usr/src/app/out/full/ .
RUN turbo run build --filter=bot && \
    pnpm --filter=bot deploy --prod --legacy /prod/bot

FROM node:26.12.1-alpine AS runner
ENV NODE_ENV=production
WORKDIR /usr/src/app
COPY --from=installer --chown=node:node /prod/bot/ ./
USER node

HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
  CMD node -e 'fetch("http://127.0.0.1:" + (process.env.PORT ?? 3000) + "/health").then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))'
CMD ["node", "--enable-source-maps", "dist/main.js"]
