FROM node:24-alpine AS build
WORKDIR /app
ARG BUILD_COMMIT=development
ENV VITE_BUILD_COMMIT=$BUILD_COMMIT
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json .npmrc ./
COPY apps/web/package.json apps/web/package.json
RUN pnpm install --frozen-lockfile
COPY apps/web apps/web
RUN pnpm --filter @xianyu/web build

FROM nginx:1.29-alpine
ARG BUILD_COMMIT=development
LABEL org.opencontainers.image.revision=$BUILD_COMMIT
COPY infra/docker/web.nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/apps/web/dist /usr/share/nginx/html
EXPOSE 80
