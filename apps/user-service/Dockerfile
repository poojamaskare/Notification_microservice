# Build context is the repository root — the service depends on workspace packages.
FROM node:22-alpine AS build
WORKDIR /app

# Manifests first: this layer is cached until a dependency actually changes.
COPY package.json package-lock.json ./
COPY packages/contracts/package.json packages/contracts/
COPY packages/common/package.json packages/common/
COPY apps/user-service/package.json apps/user-service/
RUN npm ci

COPY packages ./packages
COPY apps/user-service ./apps/user-service
RUN npm run build -w @platform/contracts \
 && npm run build -w @platform/common \
 && npm run build -w user-service \
 && npm prune --omit=dev

FROM node:22-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production

# wget is used by the compose healthcheck.
RUN apk add --no-cache wget

COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/package.json ./package.json
COPY --from=build /app/packages ./packages
COPY --from=build /app/apps/user-service/dist ./apps/user-service/dist
COPY --from=build /app/apps/user-service/package.json ./apps/user-service/package.json
COPY apps/user-service/migrations ./apps/user-service/migrations

# Never run as root.
USER node
EXPOSE 4001
CMD ["node", "apps/user-service/dist/main.js"]
