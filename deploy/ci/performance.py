"""Report timing metadata only. No logs, fixture data or job output is archived."""

from datetime import datetime, timezone
import json
import os
from pathlib import Path
import subprocess

from affected import git, plan

# Successful PRs in the pre-change sample. Round only after summing.
MEDIAN = {"storefront": 135, "commerce": 145.5, "field / verify": 519}
P90 = {
    "policies": 23,
    "telemetry-tests": 18,
    "storefront": 159,
    "commerce": 161,
    "field / verify": 684,
}
LANES = {
    "storefront": "storefront",
    "commerce": "commerce",
    "field / browser": "browser",
    "field / verify": "android",
}
API_ERRORS = (KeyError, ValueError, TypeError, OSError, subprocess.SubprocessError)


def api(path):
    repo = os.environ["GITHUB_REPOSITORY"]
    return json.loads(
        subprocess.check_output(
            ["gh", "api", f"repos/{repo}/actions/{path}"],
            timeout=10,
            stderr=subprocess.PIPE,
        )
    )


def seconds(start, end):
    def parse(value):
        return datetime.fromisoformat(value.replace("Z", "+00:00"))

    return max(0, int((parse(end) - parse(start)).total_seconds()))


def measure(run, jobs, now, scope):
    start = run["created_at"] if run["run_attempt"] == 1 else run["run_started_at"]
    complete = run["status"] == "completed"
    end = run["updated_at"] if complete else now
    active = [
        j for j in jobs if j.get("started_at") and j.get("conclusion") != "skipped"
    ]
    elapsed = {
        j["name"]: seconds(j["started_at"], j["completed_at"] or end) for j in active
    }
    finishes = [
        j for j in active if j.get("completed_at") and j["name"] != "validation"
    ]
    last = (
        max(finishes, key=lambda j: j["completed_at"])["name"]
        if finishes
        else "pending"
    )
    path = (["policies"] if last in LANES else []) + [last]
    if not complete:
        path.append("validation")
    avoided = 0
    skipped = []
    if scope:
        skipped = [name for name, key in LANES.items() if not scope["jobs"][key]]
        for name, median in MEDIAN.items():
            # No standalone baseline for just the Android part of the old job.
            if (
                not scope.get("delegated")
                and name in skipped
                and (name != "field / verify" or "field / browser" in skipped)
            ):
                avoided += median
    return dict(
        run=run["id"],
        attempt=run["run_attempt"],
        complete=complete,
        wall_s=seconds(start, end),
        queue_s=min((seconds(start, j["started_at"]) for j in active), default=None),
        critical_path=path,
        job_seconds=elapsed,
        runner_s=sum(elapsed.values()),
        plan_skips=skipped,
        estimated_avoided_s=avoided,
        over_p90=[n for n, t in elapsed.items() if n in P90 and t > P90[n]],
    )


def nightly(report, jobs):
    # Advisory comparison only. Never select work from this sample.
    files = git("diff", "--no-renames", "--name-only", "-z", "HEAD^", "HEAD", "--")
    scope = plan([f.decode() for f in files.split(b"\0") if f])
    report["last_merge_areas"] = scope["areas"]
    report["possible_misses"] = [
        j["name"]
        for j in jobs
        if j.get("conclusion") == "failure"
        and j["name"] in LANES
        and not scope["jobs"][LANES[j["name"]]]
    ]
    recent = api("workflows/newsis.yml/runs?status=completed&per_page=30")[
        "workflow_runs"
    ]
    # Signals for follow-up, never automatically retry a test.
    report["repeat_attempts"] = [r["id"] for r in recent if r["run_attempt"] > 1]
    report["outcome_changes"] = [
        r["id"]
        for i, r in enumerate(recent)
        if r["conclusion"] == "success"
        and any(
            p["head_sha"] == r["head_sha"]
            and p["event"] == r["event"]
            and p["conclusion"] == "failure"
            for p in recent[i + 1 :]
        )
    ]
    report["recent_workflows_s"] = {
        str(r["id"]): seconds(r["created_at"], r["updated_at"]) for r in recent
    }


def summary(data, out):
    print(
        "### CI performance · "
        + ("completed" if data["complete"] else "through validation so far"),
        file=out,
    )
    print(
        f"\nElapsed {data['wall_s']} s · initial queue {data['queue_s']} s · runner {data['runner_s'] / 60:.2f} min (raw job time)",
        file=out,
    )
    print(
        "\nCritical path (last finisher) · " + " → ".join(data["critical_path"]),
        file=out,
    )
    print("\nJob | Seconds\n---|---:", file=out)
    for name, value in data["job_seconds"].items():
        print(f"{name} | {value}", file=out)
    if data.get("cache_hits"):
        print(
            "\nExact cache restores · "
            + ", ".join(
                f"{key} {'hit' if hit else 'miss'}"
                for key, hit in data["cache_hits"].items()
            ),
            file=out,
        )
    print("\nPlanned skips · " + (", ".join(data["plan_skips"]) or "none"), file=out)
    print(
        f"\nEstimated runner minutes avoided from skipped jobs · {data['estimated_avoided_s'] / 60:.2f} (historical medians, excludes cache gains)",
        file=out,
    )
    print(
        "\nOver historical PR P90 · " + (", ".join(data["over_p90"]) or "none"),
        file=out,
    )
    print(
        "\nSee job summaries for cache hits, BuildKit layers, slowest tests and emulator time.",
        file=out,
    )
    if "recent_workflows_s" in data:
        print(
            "\nCompleted delivery runs · total elapsed including release steps where applicable\n",
            file=out,
        )
        for run, duration in data["recent_workflows_s"].items():
            print(f"- Run {run} · {duration} s", file=out)
    for key in (
        "last_merge_areas",
        "possible_misses",
        "repeat_attempts",
        "outcome_changes",
    ):
        if key in data:
            print(
                "\n"
                + key.replace("_", " ").capitalize()
                + " · "
                + (", ".join(map(str, data[key])) or "none"),
                file=out,
            )


def main():
    env = os.environ
    path = f"runs/{int(env['GITHUB_RUN_ID'])}/attempts/{int(env['GITHUB_RUN_ATTEMPT'])}"
    with open(env["GITHUB_STEP_SUMMARY"], "a") as out:
        try:
            run = api(path)
            jobs = api(path + "/jobs?per_page=100")["jobs"]
            report = measure(
                run,
                jobs,
                datetime.now(timezone.utc).isoformat(),
                json.loads(env.get("PLAN") or "null"),
            )
        except API_ERRORS:
            print(
                "::warning::Timing metadata unavailable. See the Actions job timeline."
            )
            report = {"unavailable": True}
            print("Timing metadata unavailable for this attempt.", file=out)
        else:
            report["cache_hits"] = {
                key.lower(): env["CACHE_" + key] == "true"
                for key in ("HANDBOOK", "CHROMIUM", "DEPENDENCIES", "TRAINING")
                if env.get("CACHE_" + key) in ("true", "false")
            }
            if env["GITHUB_EVENT_NAME"] == "schedule":
                try:
                    nightly(report, jobs)
                except API_ERRORS:
                    print(
                        "::warning::Historical or last merge timing comparison unavailable."
                    )
            summary(report, out)
        Path("ci-performance.json").write_text(json.dumps(report, indent=2) + "\n")


if __name__ == "__main__":
    main()
