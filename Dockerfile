# syntax=docker/dockerfile:1@sha256:572cebbc2b15e6f84c077742952674889cb63cd5e9b80abdffcbe587b6f19183

###############################################################################
# Single image that runs BOTH the OpenBao server and our Next.js BFF/UI.
#   - OpenBao listens internally on 127.0.0.1:8200
#   - Next.js (standalone) listens on 0.0.0.0:3000 and is the only exposed port
#   - In compatibility mode Next proxies /v1/* and /ui/* to OpenBao
###############################################################################

# Keep the local default in sync with .openbao-version and .openbao-image.
# OPENBAO_VERSION selects another tag; OPENBAO_IMAGE can override the full ref.
ARG OPENBAO_VERSION
ARG OPENBAO_IMAGE=quay.io/openbao/openbao:${OPENBAO_VERSION:-2.7.4@sha256:6e7c059d654591ae0bc342e9d86d7f8e8c63ecc3353d1b7ea9087da302969908}
# The last OpenBao that can read `file` storage. Only the entrypoint's one-time
# migration of volumes from older images runs it; drop once those are migrated.
ARG LEGACY_OPENBAO_VERSION
ARG LEGACY_OPENBAO_IMAGE=quay.io/openbao/openbao:${LEGACY_OPENBAO_VERSION:-2.6.3@sha256:a60afafda36337abe833c4a63894bf1095098f29abea4091e7e555a33dd52889}
ARG NODE_IMAGE=node:22-alpine@sha256:4e5e4d771c83a7427bf92fa7706b43a3bb0e0374ff2583319a4af2e46e05e694
FROM ${OPENBAO_IMAGE} AS openbao
FROM ${LEGACY_OPENBAO_IMAGE} AS openbao-legacy

# --- Stage 1: install dependencies ------------------------------------------
FROM ${NODE_IMAGE} AS deps
RUN corepack enable
WORKDIR /app
COPY package.json pnpm-lock.yaml* ./
# Reproducible installs: use a frozen lockfile when one is present, and only
# fall back to a fresh resolve when there genuinely is no lockfile — never
# silently on a frozen-install failure (which would mask dependency drift).
RUN if [ -f pnpm-lock.yaml ]; then pnpm install --frozen-lockfile; else pnpm install; fi

# --- Stage 2: build the Next.js standalone output ---------------------------
FROM ${NODE_IMAGE} AS builder
RUN corepack enable
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
ARG NEXT_PUBLIC_BUILD_REVISION
RUN pnpm build

# Shared by both runtime images below.
FROM ${NODE_IMAGE} AS runtime-base
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000
# Package managers are unused at runtime; removing them shrinks the attack surface.
RUN rm -rf /usr/local/lib/node_modules /opt/yarn-* \
    /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /usr/local/bin/yarn /usr/local/bin/yarnpkg \
  && apk --no-cache --purge del apk-tools
# App files stay root-owned, so the runtime user can't modify them.
COPY --from=builder /app/.next/standalone ./
COPY --from=builder /app/.next/static ./.next/static
COPY --from=builder /app/public ./public
EXPOSE 3000

# UI only, for an existing OpenBao: `--target ui`, then set OPENBAO_ADDR.
FROM runtime-base AS ui
# raw: an existing OpenBao is shown as it is. Set managed for the UI's own conventions.
ENV UI_DB_PATH=/data/ui.db \
    OPENBAO_UI_INVASIVE_MODE=raw
RUN mkdir -p /data \
  && addgroup -S -g 10001 openbao-ui && adduser -S -u 10001 -G openbao-ui openbao-ui \
  && chown openbao-ui:openbao-ui /data
# A numeric USER lets Kubernetes enforce runAsNonRoot.
USER 10001:10001
# Kubernetes sets HOSTNAME to the pod name, which Next.js would bind to.
ENTRYPOINT ["/bin/sh", "-c", ": \"${OPENBAO_ADDR:?set OPENBAO_ADDR to the OpenBao API address}\"; HOSTNAME=0.0.0.0 exec node server.js"]

# --- Stage 3: runtime (Node + the OpenBao binary) ---------------------------
# No extra OS packages: the readiness probe uses Node's built-in fetch and
# signal handling is delegated to Docker's init (run with `--init` / compose
# `init: true`). Keeps the image lean and free of build-time network deps.
FROM runtime-base AS runner
ENV OPENBAO_ADDR=http://127.0.0.1:8200 \
    HOSTNAME=0.0.0.0
COPY --from=openbao /usr/bin/bao /usr/local/bin/bao
COPY --from=openbao-legacy /usr/bin/bao /usr/local/bin/bao-legacy
COPY docker/openbao.hcl /bao/config/openbao.hcl
COPY docker/entrypoint.sh /usr/local/bin/entrypoint.sh
# For the OpenBao Helm chart, which calls the stock image's entrypoint by path.
COPY docker/docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
RUN chmod +x /usr/local/bin/entrypoint.sh /usr/local/bin/docker-entrypoint.sh \
  && mkdir -p /bao/file \
  && addgroup -S -g 101 bao && adduser -S -u 100 -G bao bao \
  && chown bao:bao /bao/file
# Same uid as before, so existing volumes stay writable.
USER 100:101
# Run with `docker run --init` (or compose `init: true`) so PID 1 reaps the
# two child processes (OpenBao + Next.js) cleanly.
ENTRYPOINT ["/usr/local/bin/entrypoint.sh"]
