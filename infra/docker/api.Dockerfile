FROM node:24-alpine AS build
WORKDIR /app
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json .npmrc ./
COPY apps/api/package.json apps/api/package.json
COPY packages/domain/package.json packages/domain/package.json
COPY packages/platform/package.json packages/platform/package.json
COPY packages/config/package.json packages/config/package.json
COPY packages/contracts/package.json packages/contracts/package.json
COPY packages/db/package.json packages/db/package.json
COPY packages/queue/package.json packages/queue/package.json
COPY packages/observability/package.json packages/observability/package.json
COPY packages/application/package.json packages/application/package.json
RUN pnpm install --frozen-lockfile
COPY apps/api apps/api
COPY packages/domain packages/domain
COPY packages/platform packages/platform
COPY packages/config packages/config
COPY packages/contracts packages/contracts
COPY packages/db packages/db
COPY packages/queue packages/queue
COPY packages/observability packages/observability
COPY packages/application packages/application
RUN pnpm --filter @xianyu/api... build

FROM node:24-alpine
WORKDIR /app
ARG BUILD_COMMIT=development
LABEL org.opencontainers.image.revision=$BUILD_COMMIT
ENV NODE_ENV=production
ENV BUILD_COMMIT=$BUILD_COMMIT
COPY --from=build /app /app
EXPOSE 3000
CMD ["node", "apps/api/dist/server.js"]
