# syntax=docker/dockerfile:1

# Vereins-Homepage: Astro als Node-Server mit Pflege-Portal (/admin).
# Inhalte, Uploads und Zugänge liegen in /data (Volume) – das Image selbst bleibt unverändert.

FROM node:24-alpine AS base
WORKDIR /app
ENV ASTRO_TELEMETRY_DISABLED=1
RUN npm install -g pnpm@12.16.1

# ---------- Build ----------
# Läuft auf der Plattform des Build-Rechners: Das Ergebnis (dist/) ist reines JavaScript, die
# plattformabhängigen Pakete (z. B. sharp) kommen aus prod-deps. So bleibt der arm64-Build schnell.
FROM --platform=$BUILDPLATFORM node:24-alpine AS build
WORKDIR /app
ENV ASTRO_TELEMETRY_DISABLED=1
RUN npm install -g pnpm@12.16.1
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile
COPY . .
# Typprüfung + Build (Adressen werden erst zur Laufzeit gelesen, siehe .env.example)
RUN pnpm build

# ---------- Nur Laufzeit-Abhängigkeiten ----------
FROM base AS prod-deps
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile --prod

# ---------- Auslieferung ----------
FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=8080 \
    DATA_DIR=/data \
    SEED_DIR=/app/seed \
    ASTRO_TELEMETRY_DISABLED=1 \
    NODE_OPTIONS=--disable-warning=ExperimentalWarning

COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY package.json ./
COPY seed ./seed

# /backups: optionales eigenes Volume für lokale Sicherungen (BACKUP_DIR=/backups, siehe docs/DEPLOYMENT.md)
RUN mkdir -p /data /backups && chown node:node /data /backups
USER node
VOLUME ["/data"]
EXPOSE 8080

# Beim allerersten Start werden die Startinhalte eingespielt und Bilder umgerechnet (dauert etwas)
HEALTHCHECK --interval=30s --timeout=5s --start-period=90s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1:8080/healthz || exit 1

CMD ["node", "dist/server/entry.mjs"]
