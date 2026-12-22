# Starfall: one Node process serving the built client and the game server. See docs/DEPLOY.md.
FROM node:22-slim AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
# The version on the menu and in /healthz (deploy/version.sh); without it, package.json's.
ARG APP_VERSION=""
RUN APP_VERSION="$APP_VERSION" npm run build

FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production PORT=8080 FEEDBACK_DIR=/data
COPY package*.json ./
RUN npm ci --omit=dev
COPY --from=build /app/dist ./dist
COPY server ./server
COPY shared ./shared
ARG APP_VERSION=""
ENV APP_VERSION=$APP_VERSION
RUN mkdir -p /data && chown node:node /data
VOLUME /data
EXPOSE 8080
USER node
CMD ["node", "server/index.js", "--prod"]
