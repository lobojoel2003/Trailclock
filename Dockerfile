# syntax=docker/dockerfile:1.7
# Trailclock hub: stores race logs in SQLite, relays sync between devices and
# serves the offline web app.

# Any Node 22.17+ image works; override to use a registry mirror.
ARG NODE_IMAGE=node:24-bookworm-slim

FROM ${NODE_IMAGE} AS build
WORKDIR /src
COPY package.json package-lock.json ./
COPY packages/rules/package.json packages/rules/
COPY packages/sync/package.json packages/sync/
COPY apps/hub/package.json apps/hub/
COPY apps/web/package.json apps/web/
# Behind a TLS-inspecting proxy? Pass its CA: docker build --secret id=ca,src=proxy-ca.crt .
RUN --mount=type=secret,id=ca,required=false \
    if [ -f /run/secrets/ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/ca; fi; \
    npm ci --ignore-scripts --no-audit --no-fund
COPY . .
ARG TRAILCLOCK_VERSION=0.0.0-dev
ARG TRAILCLOCK_BUILD=docker
ARG TRAILCLOCK_COMMIT=unknown
ENV TRAILCLOCK_VERSION=${TRAILCLOCK_VERSION} \
    TRAILCLOCK_BUILD=${TRAILCLOCK_BUILD} \
    TRAILCLOCK_COMMIT=${TRAILCLOCK_COMMIT}
RUN npm run build

FROM ${NODE_IMAGE} AS runtime
ARG TRAILCLOCK_VERSION=0.0.0-dev
ARG TRAILCLOCK_BUILD=docker
ARG TRAILCLOCK_COMMIT=unknown
LABEL org.opencontainers.image.title="Trailclock hub" \
      org.opencontainers.image.description="Checkpoint logs, rest checks and live standings for sled dog races" \
      org.opencontainers.image.source="https://github.com/lobojoel2003/Trailclock" \
      org.opencontainers.image.licenses="AGPL-3.0-only" \
      org.opencontainers.image.version="${TRAILCLOCK_VERSION}" \
      org.opencontainers.image.revision="${TRAILCLOCK_COMMIT}"
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=8787 \
    TRAILCLOCK_DATA_DIR=/data \
    TRAILCLOCK_STATIC_DIR=/app/web \
    TRAILCLOCK_VERSION=${TRAILCLOCK_VERSION} \
    TRAILCLOCK_BUILD=${TRAILCLOCK_BUILD} \
    TRAILCLOCK_COMMIT=${TRAILCLOCK_COMMIT}
WORKDIR /app
# The hub has no third-party runtime dependencies: only the two workspace packages.
COPY --from=build /src/packages/rules/package.json node_modules/@trailclock/rules/package.json
COPY --from=build /src/packages/rules/dist node_modules/@trailclock/rules/dist
COPY --from=build /src/packages/sync/package.json node_modules/@trailclock/sync/package.json
COPY --from=build /src/packages/sync/dist node_modules/@trailclock/sync/dist
COPY --from=build /src/apps/hub/package.json hub/package.json
COPY --from=build /src/apps/hub/dist hub/dist
COPY --from=build /src/apps/web/build web
COPY LICENSE ./
RUN mkdir -p /data && chown node:node /data
USER node
VOLUME ["/data"]
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.PORT||8787)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
CMD ["node", "--disable-warning=ExperimentalWarning", "hub/dist/main.js"]
