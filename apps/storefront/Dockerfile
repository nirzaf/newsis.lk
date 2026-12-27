FROM node:24-bookworm-slim
WORKDIR /app
ENV MEDUSA_DISABLE_TELEMETRY=true NODE_OPTIONS=--max-old-space-size=4096
RUN corepack enable && corepack prepare pnpm@10.34.10 --activate
COPY package.json pnpm-lock.yaml ./
RUN --mount=type=cache,id=newsis-shop,target=/store pnpm install --store-dir /store --frozen-lockfile
COPY . .
ARG VITE_MEDUSA_BACKEND_URL=https://api.newsis.lk
ARG VITE_STOREFRONT_URL=https://newsis.lk
ARG VITE_MEDUSA_PUBLISHABLE_KEY
ARG VITE_NEWSIS_TELEMETRY=0
ENV VITE_MEDUSA_BACKEND_URL=$VITE_MEDUSA_BACKEND_URL VITE_STOREFRONT_URL=$VITE_STOREFRONT_URL
RUN test -n "$VITE_MEDUSA_PUBLISHABLE_KEY" && pnpm build
ENV NODE_ENV=production PORT=5176 HOST=0.0.0.0
USER node
CMD ["node","server.mjs"]
