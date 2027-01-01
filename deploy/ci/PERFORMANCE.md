# Measuring NEWSIS delivery

This is CI validation scope. The VPS decides what to stage from its own last successful delivery. A passing check on a subset of the workspace cannot authorise release.

## Baseline before the change

[80 completed runs](delivery-baseline.csv) of [NEWSIS delivery](../../.github/workflows/newsis.yml) from 29 December 2026 13:09 through 1 January 2027 13:57 UTC, at or before `bdf0b7e9d608e500331efb21cf63b39ae2c5ff78`. The sample excludes in-progress runs and the separate live SEO audit. All were attempt 1. Each CSV row links to `https://github.com/nirzaf/newsis.lk/actions/runs/RUN` by its first column.

Values below are seconds. Wall time is created to updated for a completed run. Queue time ends at the earliest started job. Runner time sums started to completed for non-skipped jobs, including parallel work. GitHub billing can round differently. P90 is nearest rank.

| Sample | Runs | Wall median / P90 / max | Runner median / P90 / max | Total runner min |
| --- | ---: | ---: | ---: | ---: |
| All | 80 | 581.5 / 1175 / 1296 | 905 / 1487 / 1663 | 1342.07 |
| PR | 55 | 528 / 767 / 907 | 812 / 1048 / 1241 | 766.55 |
| Successful PR | 48 | 525.5 / 699 / 907 | 806 / 992 / 1241 | 662.72 |
| Closest successful PRs | 5 | 699 / 806 / 806 | 992 / 1121 / 1121 | 83.23 |
| Main push | 25 | 1088 / 1252 / 1296 | 1421 / 1550 / 1663 | 575.52 |
| Successful main | 21 | 1138 / 1252 / 1296 | 1455 / 1550 / 1663 | 504.23 |

The five closest PRs already had both browser environments, concurrent SDK preparation and ExpenseSyncTest. Compare against runs 53148305304, 53132887310, 53131911266, 53128525413 and 53110675415. The older population includes less instrumentation. The last successful [PR #90 run](https://github.com/nirzaf/newsis.lk/actions/runs/53148305304) took 627 s wall and 902 s runner time. It is a useful single-run comparison for similar tests.

| Successful PR job | Median / P90 / max in seconds |
| --- | ---: |
| Initial queue | 4 / 7 / 7 |
| Policies | 15.5 / 23 / 27 |
| Telemetry | 10 / 18 / 20 |
| Storefront | 135 / 159 / 191 |
| Commerce | 145.5 / 161 / 175 |
| Field Sales | 519 / 684 / 903 |

Field Sales finished last on all 48 successful PRs. The median Training build was 257.5 s, Live 74 s, and the emulator step 243 s in the seven runs containing it. The last five spent a median 82 s running Playwright alongside SDK setup, after 19 s installing Chromium. A Maven cache hit on PR #90 still left 412 Gradle tasks to execute. On main, waiting for the production receipt cost a median 426 s. Four pushes failed this step. Removing that wait would discard the only signal of completed staging and activation.

## Selection and historical replay

The [selector](affected.py) reads local Git trees with complete history, no path-count limit, NUL-separated names, and both sides of moves. For PRs it checks the single merge base to head plus base to actual tested merge, and verifies the tested merge's parents. For ordinary pushes it compares the complete before and after range. Shallow, missing, ambiguous, empty, forced and divergent comparisons select everything. Unknown owners, automation, workspace dependencies, the bridge, shared business contracts, authentication, finance, inventory, migrations and sync code also select everything. Review new paths alongside the dependency map and its tests. A generic file name cannot guarantee that a semantic change has no cross-application impact.

Every revision checks documentation, policy, ERP and bridge contracts, shell scripts, release rules, telemetry and the synthetic gateway. The handbook imports the Admin catalogue. All application jobs depend on successful policies. Telemetry runs concurrently and must also pass validation.

| Ordinary change | Additional coverage |
| --- | --- |
| Handbook and known documentation | None |
| Storefront, public assets, storefront lock and browser scripts | Storefront |
| Admin-only UI | Commerce, including branded Admin |
| Medusa server, backend lock, mail relay | Commerce and storefront |
| Sidebar display | ERP checks in policies, including JS syntax |
| ERP catalogue, pack units, retail integration | Commerce, storefront and both Field Sales jobs |
| Location generator | Storefront and both Field Sales jobs |
| Field Sales browser tests and executable requirements | Browser |
| Field Sales client, API, mobile config, native, Bun lock | Browser and Android. Requirements link to native tests and Capacitor bundles web changes. |

A codex branch push can delegate the expensive jobs only when a matching same-repository PR run exists for the same SHA, branch, base and PR, the base is an ancestor and the PR covers every changed path. An uncertain lookup retains the push checks. The PR remains authoritative. Full changes keep their checks. A scheduled run compares the last landed diff with failed jobs to highlight possible omissions. The full main run covers earlier merges in the same day.

The checkout logs of all 55 PRs supplied the exact Git head and base pairs in the CSV. Replaying the file sets retained all six handbook failures and the Field Sales type/lint/test failure. Of 55 runs, 51 selected all applications. Two storefront changes would avoid 610 and 514 runner seconds, one native change 317 s and a handbook change 670 s. The **estimate** is 2,111 of 2,933 seconds (72.0%) on those four PRs, 4.6% across all PRs. Stopping after the six failed policies could additionally avoid 5,699 runner seconds. These are gross skipped durations before aggregate job overhead and cache effects. Replay verifies selection, without claiming the historical software ran again.

Reproduce with a full clone containing the historical PR commits. A missing old object must be fetched before replay. The live planner falls back to full coverage for an unavailable revision.

```sh
PYTHONPATH=deploy/ci python3 -B - <<'PY'
import csv, affected
with open("deploy/ci/delivery-baseline.csv") as source:
    rows = [r for r in csv.DictReader(source) if r["event"] == "pull_request"]
saved = 0
for r in rows:
    paths = affected.changes(r["pr_base"], r["head"], pr=True)
    jobs = affected.outputs(affected.plan(paths))
    assert not r["failed_job"] or r["failed_job"] == "policies" or jobs[r["failed_job"].split()[0]]
    saved += sum(int(r[n+"_s"]) for n in ("storefront", "commerce", "field") if not jobs[n])
print(len(rows), "PRs,", saved, "gross runner seconds avoided")
PY
```

## Build and isolation choices

- Use one BuildKit scope per architecture, image and trust level. Main pushes only import main layers. PRs can read the main layers and write to the review scope under their merge ref. BuildKit checks base images, instructions, manifests, patches and context contents. The checked-out paths use explicit exclusions, a public fixture key and synthetic services. Release credentials are supplied outside image builds. The hub of the commerce tests is the exact local image loaded by Buildx. The main-only publisher tags it without rebuilding.
- Local Buildx comparison at the baseline used one disposable docker-container builder, loaded images, identical public build args and immediate repeat builds. The bridge took 17 → 2 s, storefront 19 → 1 s and backend 64 → 6 s. Cold means no prior build of that application. Later applications shared some base layers. Network cache transfers and runner setup on GitHub can outweigh those gains.
- Keep Node 24, pnpm 10.34.10, Bun 1.5.0, Java 21, the committed locks and existing Android SDK targets. Cache the handbook store and the Chromium installation. Run the frozen install and browser prerequisite checks every time. Separate runners need independent Bun workspaces. Sharing installed modules, browser state or generated APKs across runners would require extra uploads and risk stale builds.
- Use one Playwright pool of three workers with per-test scheduling. The measured Training and Live workloads differ substantially, so each uses a shared work queue instead of fixed file-count shards or separate browser runners. Separate invocations preserve their environment and fresh app server. Keep the timed negative popup assertions, the health polling and the Android repository rate-limit backoff. The storefront's network-isolated Node tests overlap its Chrome checks, which still run sequentially against the same mutable fixture.
- Overlap emulator boot with Gradle, bound framework and package readiness, disable device networking and require successful instrumentation. Keep the Training and Live assets, builds and provenance separate. Wrapper and Maven restore use the existing versioned key. Training alone restores Gradle task outputs keyed by toolchain, configuration and Field Sales tree. Gradle validates task inputs before reuse. Live runs with the build cache disabled and Gradle can only reuse valid local intermediates. No PR signing input is accepted by production.
- The first [hosted run](https://github.com/nirzaf/newsis.lk/actions/runs/53153677714) had cold image scopes and a new Training cache, with a Maven hit. It passed in 545 s wall and 1,033 runner seconds. Against the five comparable PRs this was 22.0% faster but used 41 more runner seconds. Browser times went from 47.4 and 34.5 s on PR #90 to 30.8 and 17.3 s. Android ran all 11 expense tests. The subsequent PR run also overlaps the storefront tests, checks uploaded bundle metadata and uses an OS-specific Chromium key. Compare the run links on the PR before attributing savings to any one optimisation.

## Monitoring and recovery

The policies summary records areas and reasons. Validation checks every required result, nested browser and Android revisions and same-run web bundle ID, size, expiry and SHA-256 upload digest against the Actions service. PR head and base must still match. Existing release-side APK and archive integrity checks remain necessary. A red or missing validation check means a candidate needs investigation. No branch protection setting was changed.

The job summary and 30-day `ci-performance-ATTEMPT` artifact record elapsed wall and runner time up to measurement, initial queue delay, slowest completed validation lane, skipped work, exact dependency cache restores, estimated gross avoided time and per-job P90 signals. Allow for the final summary upload, cleanup and any subsequent production steps. See the browser job for slow tests, the Android job for emulator time and the BuildKit summaries for layers. Nightly reports exact elapsed times of the last 30 completed runs and highlights reruns, differing outcomes for identical heads and possible selector misses. Investigate those signals before treating them as flakes. A timing API outage produces an explicit warning. Missing acceptance evidence still fails validation.

Use the repository override in the [delivery guide](README.md) to disable partial selection, or revert these CI commits through review. A cache miss rebuilds from source. Change the corresponding cache version to invalidate a suspect namespace. The independently installed VPS controller and its Dockerfile require operator review for any future installation. Retain its existing last-success ancestor check, staging on two disposable database copies, backups, rollback, release receipt, source archives, signing and publication checks. In particular, a PR diff cannot identify all components since a failed, cancelled or rolled-back delivery. There is no new selective production deployment path.
