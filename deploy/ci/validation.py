"""Fail closed even when an entire reusable workflow or a nested job is skipped."""

import json
import os
import re
import subprocess
import sys

from affected import JOBS, from_areas, outputs, plan


def artifact(field, metadata, run):
    # Validate the immutable upload receipt against GitHub. Never fetch or sign a PR APK.
    digest = field["digest"].removeprefix("sha256:")
    if not (
        re.fullmatch(r"[a-f0-9]{64}", digest)
        and metadata["digest"] == "sha256:" + digest
        and metadata["name"] == "newsis-field-web"
        and metadata["size_in_bytes"] > 0
        and metadata["expired"] is False
        and metadata["workflow_run"]["id"] == int(run)
        and metadata["id"] == int(field["artifact"])
    ):
        raise ValueError("Incorrect or incomplete Field Sales artifact")


def check(needs, sha, require_full, branch=False):
    p = json.loads(needs["policies"]["outputs"]["plan"])
    if set(p["jobs"]) != set(JOBS) or (
        require_full and p != plan(force="full regression")
    ):
        raise ValueError("Invalid validation scope")
    if "delegated" in p:
        if (
            not branch
            or type(p["delegated"]) is not int
            or p["delegated"] <= 0
            or p["full"]
            or any(p["jobs"].values())
        ):
            raise ValueError("Invalid delegated push")
    elif p != from_areas(p["areas"], p["full"]):
        raise ValueError("Inconsistent validation plan")
    expected = outputs(p)
    for name in ("policies", "telemetry-tests", "storefront", "commerce", "field"):
        state = "success" if expected.get(name, True) else "skipped"
        if needs[name]["result"] != state:
            raise ValueError(f"{name} must report {state}")
    for job in JOBS:
        output = needs["field" if job in ("browser", "android") else job]["outputs"]
        if expected[job] and output.get(job) != sha:
            raise ValueError(f"Missing {job} verification for tested revision")
    if expected["android"] and not re.fullmatch(
        "[1-9][0-9]*", needs["field"]["outputs"].get("artifact", "")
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
        needs = json.loads(env["RESULTS"])
        p = check(
            needs,
            env["GITHUB_SHA"],
            env["GITHUB_EVENT_NAME"] in ("schedule", "merge_group")
            or env["GITHUB_REF"] == "refs/heads/main"
            or env.get("FORCE_FULL") == "true",
            branch=env["GITHUB_EVENT_NAME"] == "push"
            and env["GITHUB_REF"].startswith("refs/heads/codex/"),
        )
        if outputs(p)["android"]:
            field = needs["field"]["outputs"]
            url = f"repos/{env['GITHUB_REPOSITORY']}/actions/artifacts/{field['artifact']}"
            artifact(
                field,
                json.loads(subprocess.check_output(["gh", "api", url])),
                env["GITHUB_RUN_ID"],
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
