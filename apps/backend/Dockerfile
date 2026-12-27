FROM node:24-bookworm-slim
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg && rm -rf /var/lib/apt/lists/*
ENV MEDUSA_DISABLE_TELEMETRY=true NODE_OPTIONS=--max-old-space-size=4096
RUN corepack enable && corepack prepare pnpm@10.34.10 --activate
COPY package.json .npmrc ./
COPY pnpm-lock.yaml pnpm-workspace.yaml ./
COPY dependency-fixes ./dependency-fixes
RUN --mount=type=cache,id=newsis-pnpm,target=/pnpm/store pnpm install --store-dir /pnpm/store --frozen-lockfile
COPY tsconfig.json medusa-config.ts ./
COPY src ./src
RUN pnpm run build && mkdir -p .medusa/server/static && chown -R node:node .medusa
WORKDIR /app/.medusa/server
ENV PATH="/app/node_modules/.bin:${PATH}"
USER node
CMD ["medusa","start"]
