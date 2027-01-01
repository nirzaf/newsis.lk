"""Plan validation only. Never use a PR diff to select production components."""

import json
import os
from pathlib import Path
import re
import subprocess

JOBS = ("storefront", "commerce", "browser", "android")
# The two Docker images in commerce are tested together. Dependency direction
# is producer -> consumer. Capacitor copies dist/client into *both* APKs.
EDGES = {
    "backend": ("commerce", "storefront"),
    "mail": ("backend",),
    "field-web": ("browser", "android"),
    "field-api": ("field-web",),
    "android": ("browser",),  # requirements.test.ts checks native test references
    "locations": ("storefront", "field-web"),
    "erp": ("policies",),
    "catalogue": ("backend", "field-api"),
}
SHA = re.compile("[0-9a-f]{40}")
# Sensitive code gets the cross-application suite even for a test-only edit.
SENSITIVE = re.compile(
    r"auth|access|permission|session|login|password|secret|security|migrat|patches|doctype|"
    r"account|financ|bank|cheque|payment|collection|credit|order|checkout|invoice|refund|"
    r"price|pricing|discount|tax|expense|settlement|stock|inventor|warehouse|bottle|"
    r"return|fulfil|approval|policy|sync|outbox|recovery|ledger|sales[_-]?rules|"
    r"contracts?|schema|idempoten|replay|offline|webhook",
    re.I,
)


def git(*args):
    return subprocess.check_output(["git", *args], stderr=subprocess.PIPE)


def changes(base, head, *, pr=False, checkout=None):
    for rev in (base, head):
        if not isinstance(rev, str) or not SHA.fullmatch(rev) or rev == "0" * 40:
            raise ValueError("invalid comparison revision")
    if git("rev-parse", "--is-shallow-repository").strip() != b"false":
        raise ValueError("shallow history")
    comparisons = [(base, head)]
    if pr:
        (ancestor,) = git("merge-base", "--all", base, head).decode().splitlines()
        comparisons = [(ancestor, head)]
        if checkout:
            # Include merge-resolution changes in the actual tested tree.
            if git("rev-list", "--parents", "-1", "HEAD").decode().split() != [
                checkout,
                base,
                head,
            ]:
                raise ValueError("unexpected merge parents")
            comparisons.append((base, checkout))
    elif git("merge-base", base, head).decode().strip() != base:
        raise ValueError("non-fast-forward")
    files = set()
    for start, end in comparisons:
        # --no-renames makes both ends explicit, even for cross-app moves.
        raw = git(
            "diff",
            "--no-renames",
            "--no-ext-diff",
            "--ignore-submodules=none",
            "--name-only",
            "-z",
            start,
            end,
            "--",
        )
        files.update(name.decode() for name in raw.split(b"\0") if name)
    return files


def owner(path):
    if path.startswith("newsis-field-sales/docs/requirements/"):
        return "browser"  # Executable coverage matrix in requirements.test.ts
    if (
        path in {"README.md", "AGENTS.md", "ERPNext.md", "LICENSE"}
        or (
            path.startswith(("docs/", "newsis-field-sales/docs/"))
            and path.endswith((".md", ".png"))
        )
        or re.fullmatch(r"newsis-field-sales/[^/]+\.md", path)
    ):
        return "docs"
    if path.startswith((".github/", "deploy/", "scripts/docs/")):
        return "automation"
    if path in {"package.json", "pnpm-workspace.yaml", "pnpm-lock.yaml"}:
        return "workspace"
    if (
        path.startswith("qts-sync/")
        or SENSITIVE.search(path)
        or path.endswith(
            (
                "/store.ts",
                "/engine.ts",
                "/client.ts",
                "/v1.py",
                "/commerce.py",
                "/hooks.py",
                "/medusa-config.ts",
            )
        )
    ):
        return "critical"
    if path.startswith("scripts/locations/"):
        return "locations"
    if path.startswith(("apps/storefront/", "public/", "scripts/verify-")):
        return "storefront"
    if path.startswith("apps/backend/src/admin/"):
        return "commerce"
    if path.startswith("apps/backend/"):
        return "backend"
    if path.startswith("apps/mail/"):
        return "mail"
    if path.startswith("newsis_sidebar/"):
        if re.search(r"/(catalogue|commerce|pack_units|retail|hooks)", path):
            return "catalogue"
        return "erp"
    if path.startswith("newsis-field-sales/apps/mobile/android/"):
        return "android"
    if path.startswith("newsis-field-sales/newsis_field_sales/"):
        return "field-api"
    if path.startswith("newsis-field-sales/tests/"):
        return "browser"
    if path.startswith("newsis-field-sales/"):
        return "field-web"
    return "unknown"


def plan(paths=(), force=None):
    direct = sorted({owner(path) for path in paths})
    reasons = {job: [] for job in JOBS}
    full = force or next(
        (x for x in direct if x in {"automation", "critical", "workspace", "unknown"}),
        None,
    )
    if not direct and not full:
        full = "empty comparison"
    for source in direct:
        todo, seen = [source], set()
        while todo:
            area = todo.pop()
            if area in seen:
                continue
            seen.add(area)
            if area in reasons:
                reasons[area].append(source)
            todo.extend(EDGES.get(area, ()))
    return {
        "full": full,
        "areas": direct,
        "jobs": {job: [full] if full else why for job, why in reasons.items()},
    }


def select(event, payload, sha, ref, force=False):
    if force or event in ("schedule", "merge_group") or ref == "refs/heads/main":
        return plan(force="full regression")
    try:
        if event == "pull_request":
            pr = payload["pull_request"]
            return plan(
                changes(pr["base"]["sha"], pr["head"]["sha"], pr=True, checkout=sha)
            )
        if event == "push" and not payload.get("forced") and payload["after"] == sha:
            return plan(changes(payload["before"], sha))
        if event == "workflow_dispatch":
            return plan(changes(payload["inputs"]["base_sha"], sha))
    except (KeyError, TypeError, OSError, ValueError, subprocess.CalledProcessError):
        pass
    return plan(force="unreliable comparison")


def outputs(p):
    return {
        **{key: bool(val) for key, val in p["jobs"].items()},
        "field": bool(p["jobs"]["android"] or p["jobs"]["browser"]),
    }


if __name__ == "__main__":
    env = os.environ
    data = json.loads(Path(env["GITHUB_EVENT_PATH"]).read_text())
    p = select(
        env["GITHUB_EVENT_NAME"],
        data,
        env["GITHUB_SHA"],
        env["GITHUB_REF"],
        env.get("FORCE_FULL") == "true",
    )
    with open(env["GITHUB_OUTPUT"], "a") as out:
        for key, value in dict(outputs(p), plan=p).items():
            print(key + "=" + json.dumps(value, separators=(",", ":")), file=out)
    with open(env["GITHUB_STEP_SUMMARY"], "a") as out:
        print("### Validation plan ·", env["GITHUB_SHA"], "\n", file=out)
        print("Areas:", ", ".join(p["areas"]) or p["full"], "\n", file=out)
        print(
            "- Run policies, ERP contracts, handbook and telemetry tests on every revision.",
            file=out,
        )
        for key, value in p["jobs"].items():
            print(
                f"- Run {key} — " + ", ".join(value)
                if value
                else f"- Skip {key} — no changed inputs or producers",
                file=out,
            )
