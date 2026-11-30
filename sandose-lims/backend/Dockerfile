# SanDose LIMS API — production image
# Smaller, non-root, healthchecked, and schema-safe on boot.

FROM node:20-alpine AS deps
WORKDIR /app
COPY package*.json ./
RUN npm ci

FROM node:20-alpine AS build
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npx prisma generate && npm run build && npm prune --omit=dev

FROM node:20-alpine AS run
WORKDIR /app
ENV NODE_ENV=production \
    TZ=Asia/Kolkata \
    PORT=3001
RUN addgroup -S app && adduser -S app -G app
COPY --from=build --chown=app:app /app/dist ./dist
COPY --from=build --chown=app:app /app/node_modules ./node_modules
COPY --from=build --chown=app:app /app/prisma ./prisma
COPY --from=build --chown=app:app /app/package*.json ./
USER app
EXPOSE 3001
# /live is process liveness only — /ready would flap the container when the DB blips.
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3001/api/v1/live || exit 1
# Never run last week's code against this week's schema.
CMD ["sh", "-c", "npx prisma migrate deploy && node dist/main"]
