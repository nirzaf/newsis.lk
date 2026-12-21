FROM node:24-bookworm-slim
WORKDIR /app
ENV MEDUSA_DISABLE_TELEMETRY=true NODE_OPTIONS=--max-old-space-size=4096
RUN corepack enable && corepack prepare pnpm@10.34.10 --activate
ENV NODE_OPTIONS=--max-old-space-size=320
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile
COPY *.ts ./
USER node
CMD ["node","--import","tsx","worker.ts"]
