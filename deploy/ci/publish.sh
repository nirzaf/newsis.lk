#!/usr/bin/env bash
# Invoked only from the main push jobs, after testing the local image.
set -euo pipefail
[[ $GITHUB_REPOSITORY == nirzaf/newsis.lk && $GITHUB_EVENT_NAME == push && $GITHUB_REF == refs/heads/main ]]
[[ $1 =~ ^(backend|bridge|field)$ && $GITHUB_SHA =~ ^[a-f0-9]{40}$ ]]
export DOCKER_CONFIG
DOCKER_CONFIG=$(mktemp -d)
trap 'rm -rf "$DOCKER_CONFIG"' EXIT
printf '%s' "$GH_TOKEN" | docker login ghcr.io -u "$GITHUB_ACTOR" --password-stdin
image="ghcr.io/nirzaf/newsis-$1"
docker tag "newsis-$1:ci" "$image:$GITHUB_SHA"
docker push "$image:$GITHUB_SHA" | tee "$DOCKER_CONFIG/push"
digest=$(awk '/digest: sha256:/ {print $3}' "$DOCKER_CONFIG/push")
[[ $digest =~ ^sha256:[0-9a-f]{64}$ ]]
echo "digest=$digest" >> "$GITHUB_OUTPUT"
