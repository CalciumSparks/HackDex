# syntax=docker/dockerfile:1
# HackDex — multi-stage production image (Next.js standalone server + node:sqlite)

FROM node:24-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

FROM node:24-alpine AS builder
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build

FROM node:24-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0 \
    HACKDEX_DB=/app/data/hackdex.db
RUN addgroup -S hackdex && adduser -S hackdex -G hackdex && mkdir -p /app/data && chown -R hackdex:hackdex /app
COPY --from=builder --chown=hackdex:hackdex /app/public ./public
COPY --from=builder --chown=hackdex:hackdex /app/.next/standalone ./
COPY --from=builder --chown=hackdex:hackdex /app/.next/static ./.next/static
USER hackdex
VOLUME ["/app/data"]
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/api/events >/dev/null 2>&1 || exit 1
CMD ["node", "server.js"]
