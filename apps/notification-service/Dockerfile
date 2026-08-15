# Build context is the repository root — the service depends on workspace packages.
FROM node:22-alpine AS build
WORKDIR /app

COPY package.json package-lock.json ./
COPY packages/contracts/package.json packages/contracts/
COPY packages/common/package.json packages/common/
COPY apps/notification-service/package.json apps/notification-service/
RUN npm ci

COPY packages ./packages
COPY apps/notification-service ./apps/notification-service
RUN npm run build -w @platform/contracts \
 && npm run build -w @platform/common \
 && npm run build -w notification-service \
 && npm prune --omit=dev

FROM node:22-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production
RUN apk add --no-cache wget

COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/package.json ./package.json
COPY --from=build /app/packages ./packages
COPY --from=build /app/apps/notification-service/dist ./apps/notification-service/dist
COPY --from=build /app/apps/notification-service/package.json ./apps/notification-service/package.json
COPY apps/notification-service/migrations ./apps/notification-service/migrations

USER node
EXPOSE 4002
CMD ["node", "apps/notification-service/dist/main.js"]
