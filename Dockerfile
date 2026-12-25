# The image of one release: the server, the built app, and the programs that save the database.
# deploy.sh builds it from a git tag. It holds no secret. Those stand in .env on the server and come in when the container starts.

FROM node:26-trixie-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build && npm prune --omit=dev
# The name of the release becomes the version that /health tells.
ARG RELEASE=unknown
RUN npm pkg set version="$RELEASE"

FROM node:26-trixie-slim
# pg_dump and pg_restore must have the same number as the database in compose.yaml.
RUN apt-get update \
  && apt-get install --yes --no-install-recommends postgresql-client-17 \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/src ./src
COPY --from=build /app/package.json /app/LICENSE.txt ./
# The server runs as an ordinary user and can write only here.
RUN mkdir /data && chown node:node /data
USER node
ENV DATA_DIR=/data
EXPOSE 8080
HEALTHCHECK --interval=10s --timeout=5s --start-period=90s --retries=3 \
  CMD ["node", "--eval", "fetch('http://127.0.0.1:8080/health').then(r => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "src/server/main.ts"]
