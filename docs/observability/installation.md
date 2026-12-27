# Install in isolation

Use [upstream v1.6.0](https://github.com/coreplanelabs/loglane/tree/v1.6.0) at 4f4c107a66a9152ba8463eb99230e5c4aba5be33. The prepared Windows checkout is in `$HOME/newsis-observability/loglane`. Reproduce on a deployment machine with Bun, Git, Docker and Buildx.

```sh
export LOGLANE_TELEMETRY=0
repo=$PWD
mkdir -p ~/newsis-observability
cd ~/newsis-observability
git clone --branch v1.6.0 --depth 1 https://github.com/coreplanelabs/loglane.git loglane
cd loglane
test "$(git rev-parse HEAD)" = 4f4c107a66a9152ba8463eb99230e5c4aba5be33
git apply "$repo/ops/observability/loglane-v1.6.0.patch"
bun install --frozen-lockfile --ignore-scripts
bun run loglane install --help
docker buildx version
docker info
```

The NEWSIS installation already exists. Never rerun installation on the shared account. The naming patch alone does not restrict authentication. Restore the private owner guard, protected installer and saved manifest per `$HOME/newsis-observability/OPERATIONS.md` before any redeployment. Test registration rejection after every API change. The runtime token has account analytics and Basin SQL read access with catalog and object writes restricted to the NEWSIS telemetry bucket. Keep the verified logmail.newsis.lk sender separate from existing mail services.

The stock bunx installer uses names already occupied by Studytomy. Run only the patched checkout. Review generated names including newsisloglane D1, KV, queues, buckets, pipelines, Analytics Engine, six Workers and the lake container. The lake-local namespace remains loglane.events inside the isolated bucket. Rate limit IDs have a separate prefix. Recheck every binding on upgrades.

Before provisioning, verify Workers Paid and R2, the intended NEWSIS account, supported sender authentication, owner allowlist, Docker build capability and free resource names. Existing website zone plan is insufficient evidence of Workers entitlement. The required runtime token needs Account Analytics Read, Workers R2 Data Catalog Write, Workers R2 SQL Read and Workers R2 Storage Write on this account. Restrict resource scope wherever supported and review shared-account exposure. Never borrow another deployment's token.

Recheck DNS and TLS on logs.newsis.lk, otel.newsis.lk, events.newsis.lk and otel-grpc.newsis.lk. The wildcard covers a single label. Do not change mail records. Protect interactive access before opening registration. Once approved, use `NEWSIS_INSTALL_APPROVED=yes bun run loglane install` in this checkout, select newsis.lk, 30 days and a verified sender. Supply credentials via protected installer input. Abort on any collision, deletion proposal or missing retention support. The guard refuses an existing config. Resolve partial installs by inventorying resources first. Use the patched deploy command for subsequent updates only after checking the saved configuration.

Verify the owner's sign-in, workspace access, ingest rules and least-privilege roles. Publish staging first. Test only synthetic events before enabling production. Review Cloudflare audit records and compare the Studytomy resource list and routes with the preflight inventory.
