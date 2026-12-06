FROM node:22.23.5-alpine3.25 AS dependencias
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force

FROM node:22.23.5-alpine3.25
ARG VERSION=dev
LABEL org.opencontainers.image.title="ventas-api" \
      org.opencontainers.image.source="https://github.com/Skuanquis/plataforma-devsecops-local" \
      org.opencontainers.image.version="${VERSION}"
ENV NODE_ENV=production \
    APP_VERSION=${VERSION} \
    PORT=3000
RUN apk upgrade --no-cache && \
    rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
           /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /opt/yarn-*
WORKDIR /app
COPY --from=dependencias /app/node_modules ./node_modules
COPY package.json ./
COPY src ./src
USER node
EXPOSE 3000
HEALTHCHECK --interval=10s --timeout=3s --start-period=20s --retries=3 CMD ["node", "src/healthcheck.js"]
CMD ["node", "--require", "./src/telemetria.js", "src/servidor.js"]
