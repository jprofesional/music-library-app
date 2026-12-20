# Headless build of the app for testing: the core server + web UI, reachable from a browser.
# End users get the Electron installers instead (see README).
FROM node:24-slim AS build
WORKDIR /app
ENV ELECTRON_SKIP_BINARY_DOWNLOAD=1
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build && npm prune --omit=dev

FROM node:24-slim
WORKDIR /app
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
RUN mkdir -p /data /music && chown node:node /data
ENV MLA_DB=/data/library.db \
    MLA_HOST=0.0.0.0 \
    MLA_PORT=4610 \
    MLA_MUSIC_DIRS=/music \
    MLA_SCAN_ON_START=1 \
    MLA_LOCAL_ONLY=1 \
    UV_THREADPOOL_SIZE=16
VOLUME /data
EXPOSE 4610
USER node
HEALTHCHECK --interval=30s --timeout=3s CMD node -e "fetch('http://127.0.0.1:4610/api/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "dist/core/server.js"]
