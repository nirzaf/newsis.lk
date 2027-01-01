"""Fail closed even when an entire reusable workflow or a nested job is skipped."""

import json
import os
import subprocess
import sys

from affected import JOBS, outputs, plan


def check(needs, sha, require_full):
    p = json.loads(needs["policies"]["outputs"]["plan"])
    if set(p["jobs"]) != set(JOBS) or (
        require_full and p != plan(force="full regression")
    ):
        raise ValueError("Invalid validation scope")
    expected = outputs(p)
    for name in ("policies", "telemetry-tests", "storefront", "commerce", "field"):
        state = "success" if expected.get(name, True) else "skipped"
        if needs[name]["result"] != state:
            raise ValueError(f"{name} must report {state}")
    for job in JOBS:
        output = needs["field" if job in ("browser", "android") else job]["outputs"]
        if expected[job] and output.get(job) != sha:
            raise ValueError(f"Missing {job} verification for tested revision")
    if (
        expected["android"]
        and not needs["field"]["outputs"].get("artifact", "").isdigit()
    ):
        raise ValueError("Missing verified Field Sales bundle")
    return p


def current(pr, latest):
    if latest["state"] != "open" or any(
        pr[side]["sha"] != latest[side]["sha"] for side in ("head", "base")
    ):
        raise ValueError(
            "PR head or base changed. Run validation on the current merge."
        )


if __name__ == "__main__":
    env = os.environ
    try:
        check(
            json.loads(env["RESULTS"]),
            env["GITHUB_SHA"],
            env["GITHUB_EVENT_NAME"] in ("schedule", "merge_group")
            or env["GITHUB_REF"] == "refs/heads/main"
            or env.get("FORCE_FULL") == "true",
        )
        if env["GITHUB_EVENT_NAME"] == "pull_request":
            with open(env["GITHUB_EVENT_PATH"]) as f:
                pr = json.load(f)["pull_request"]
            latest = subprocess.check_output(
                [
                    "gh",
                    "api",
                    f"repos/{env['GITHUB_REPOSITORY']}/pulls/{int(pr['number'])}",
                ]
            )
            current(pr, json.loads(latest))
    except (KeyError, ValueError, TypeError, subprocess.CalledProcessError) as error:
        sys.exit(f"Validation incomplete: {error}")
    print("Verified every selected check for", env["GITHUB_SHA"])
