FROM oven/bun:1.5.0 AS build
WORKDIR /field
COPY . .
RUN bun install --frozen-lockfile
RUN bun run build && cp -R dist/client /training \
 && VITE_FIELD_ENV=production VITE_NEWSIS_TELEMETRY=1 bun run build && cp -R dist/client /live \
 && test -s /live/index.html && test -s /training/index.html \
 && if cmp -s /live/index.html /training/index.html; then exit 1; fi
FROM scratch
COPY --from=build /live /field/live
COPY --from=build /training /field/training
