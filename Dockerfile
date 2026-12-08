# AI Theatre: one image for the web app and its API.
#
#   docker build -t ai-theatre .
#   docker compose up -d        (with Postgres; see compose.yaml)
#
# Debian slim, not Alpine: the voice model's runtime (onnxruntime) and the picture renderer (resvg)
# ship glibc builds only. Two stages: the first installs everything and builds the page, the second
# keeps only what runs (production packages, the built page, the server's TypeScript). The server
# runs its TypeScript through tsx, as in development, so exports' worker threads work the same.

# ── Build ──────────────────────────────────────────────────────────────────
FROM node:24-bookworm-slim AS build
WORKDIR /app

# Packages first: this layer is reused until package.json or the lockfile changes.
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --no-audit --no-fund

COPY . .
RUN npm run build \
 && npm prune --omit=dev --no-audit --no-fund \
 # The voice runtime ships binaries for every system; keep this one's (about 170 MB less).
 && arch="$(node -p process.arch)" \
 && cd node_modules/onnxruntime-node/bin/napi-v3 \
 && rm -rf darwin win32 \
 && find linux -mindepth 1 -maxdepth 1 ! -name "$arch" -exec rm -rf {} +

# ── Run ────────────────────────────────────────────────────────────────────
FROM node:24-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production \
    PORT=8787 \
    DATA_DIR=/data

# tini runs as process 1: it passes on stop signals and reaps finished child processes (ffmpeg);
# Node in that place does neither, and a container left with zombies cannot be stopped.
RUN apt-get update \
 && apt-get install -y --no-install-recommends tini \
 && rm -rf /var/lib/apt/lists/*

COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/dist ./dist
COPY --from=build --chown=node:node /app/dist-player ./dist-player
COPY --chown=node:node package.json providers.example.json billing.example.json tsconfig.json ./
COPY --chown=node:node server ./server
COPY --chown=node:node shared ./shared
COPY --chown=node:node src ./src
COPY --chown=node:node content ./content

# Lessons, recordings, exports, the voice model and (without Postgres) the database live in /data.
RUN mkdir -p /data && chown node:node /data
VOLUME /data
USER node
EXPOSE 8787

HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/healthz').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"

# Node itself is the main process, so it receives the stop signal directly.
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["node", "--import", "tsx", "server/index.ts"]
