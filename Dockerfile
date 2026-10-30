# syntax=docker/dockerfile:1.7

FROM node:24.22.0-bookworm-slim@sha256:91acba91b842bec0bf7ea6f5e09c644c7ccad72c4996ed9616d861d1c7cd60d4 AS dependencies
WORKDIR /workspace/source
COPY source/package.json source/package-lock.json ./
COPY source/vendor/purama-smarana-0.1.0.tgz ./vendor/purama-smarana-0.1.0.tgz
COPY packages /workspace/packages
RUN --mount=type=cache,target=/root/.npm,sharing=locked npm ci

FROM node:24.22.0-bookworm-slim@sha256:91acba91b842bec0bf7ea6f5e09c644c7ccad72c4996ed9616d861d1c7cd60d4 AS builder
WORKDIR /workspace/source
ARG MIDAS_STAGING_HTTP=0
ENV NEXT_TELEMETRY_DISABLED=1
ENV MIDAS_STAGING_HTTP=${MIDAS_STAGING_HTTP}
COPY --from=dependencies /workspace/source/node_modules ./node_modules
COPY --from=dependencies /workspace/packages /workspace/packages
COPY source/ ./
RUN --mount=type=secret,id=midas_env,target=/run/secrets/midas_env,required=true \
    set -eu; \
    NEXT_PUBLIC_SUPABASE_URL="$(sed -n 's/^NEXT_PUBLIC_SUPABASE_URL=//p' /run/secrets/midas_env | tail -n 1)"; \
    NEXT_PUBLIC_SUPABASE_ANON_KEY="$(sed -n 's/^NEXT_PUBLIC_SUPABASE_ANON_KEY=//p' /run/secrets/midas_env | tail -n 1)"; \
    test -n "$NEXT_PUBLIC_SUPABASE_URL"; \
    test -n "$NEXT_PUBLIC_SUPABASE_ANON_KEY"; \
    export NEXT_PUBLIC_SUPABASE_URL NEXT_PUBLIC_SUPABASE_ANON_KEY; \
    LIVE_TRADING_ENABLED=false NEXT_PRIVATE_STANDALONE=true npm run build

FROM node:24.22.0-bookworm-slim@sha256:91acba91b842bec0bf7ea6f5e09c644c7ccad72c4996ed9616d861d1c7cd60d4 AS runtime
WORKDIR /app/source
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    HOSTNAME=0.0.0.0 \
    PORT=3000 \
    LIVE_TRADING_ENABLED=false
RUN groupadd --system --gid 1001 nodejs \
    && useradd --system --uid 1001 --gid nodejs nextjs
COPY --from=builder --chown=nextjs:nodejs /workspace/source/.next/standalone /app/
COPY --from=builder --chown=nextjs:nodejs /workspace/source/.next/static /app/source/.next/static
COPY --from=builder --chown=nextjs:nodejs /workspace/source/public /app/source/public
COPY --from=builder --chown=nextjs:nodejs /workspace/source/deploy/ovh/watchdog.mjs /app/watchdog.mjs
COPY --from=builder --chown=nextjs:nodejs /workspace/source/deploy/ovh/watchdog-alerts.mjs /app/watchdog-alerts.mjs
COPY --from=builder --chown=nextjs:nodejs /workspace/source/deploy/ovh/watchdog-probe.mjs /app/watchdog-probe.mjs
COPY --from=builder --chown=nextjs:nodejs /workspace/source/deploy/ovh/watchdog-supervision.mjs /app/watchdog-supervision.mjs
COPY --from=builder --chown=nextjs:nodejs /workspace/source/deploy/ovh/supervision-core.mjs /app/supervision-core.mjs
COPY --from=builder --chown=nextjs:nodejs /workspace/source/deploy/ovh/supervision-evaluators.mjs /app/supervision-evaluators.mjs
COPY --from=builder --chown=nextjs:nodejs /workspace/source/deploy/ovh/live-worker.mjs /app/live-worker.mjs
COPY --from=builder --chown=nextjs:nodejs /workspace/source/deploy/ovh/analysis-worker.mjs /app/analysis-worker.mjs
COPY --from=builder --chown=nextjs:nodejs /workspace/source/deploy/ovh/analysis-cycle-evidence.mjs /app/analysis-cycle-evidence.mjs
USER nextjs
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/status').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "/app/source/server.js"]
