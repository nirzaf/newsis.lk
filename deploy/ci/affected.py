"""Plan validation only. Never use a PR diff to select production components."""

import json
import os
from pathlib import Path
import re
import subprocess
from urllib.parse import urlencode

JOBS = ("storefront", "commerce", "browser", "android")
# Commerce validates the backend, bridge and relay together. Dependency direction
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
    r"return|fulfil|approval|policy|sync|outbox|recovery|ledger|sales?[_-]?rules|"
    r"contracts?|schema|idempoten|replay|offline|webhook|browser-store|transaction|"
    r"vault|billing|salesapi|fieldsalesplugin|middleware|/cart[./-]|/centre/types\.ts|"
    r"item[_-]codes|/operations\.py|/linecontrols\.tsx|/salereview\.tsx|/visibility\.py",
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
        path
        in {
            "README.md",
            "AGENTS.md",
            "ERPNext.md",
            "LICENSE",
            "deploy/ci/README.md",
            "deploy/ci/PERFORMANCE.md",
        }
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
    if path.startswith(("apps/storefront/", "public/")):
        return "storefront"
    if path in (
        "scripts/verify-seo.py",
        "scripts/verify-promotion-popup.py",
        "scripts/verify-shop.py",
        "scripts/verify-storefront-gtm.py",
        "scripts/verify-storefront-policies.py",
    ):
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
    return from_areas(sorted({owner(path) for path in paths}), force)


def from_areas(direct, force=None):
    reasons = {job: [] for job in JOBS}
    full = force or next(
        (x for x in direct if x in {"automation", "critical", "workspace", "unknown"}),
        None,
    )
    if any(
        area
        not in {*EDGES, *JOBS, "docs", "automation", "workspace", "critical", "unknown"}
        for area in direct
    ):
        full = "unknown"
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


def query(path, **filters):
    repo = os.environ["GITHUB_REPOSITORY"]
    return json.loads(
        subprocess.check_output(
            ["gh", "api", f"repos/{repo}/{path}?{urlencode(filters)}"],
            timeout=8,
            stderr=subprocess.PIPE,
        )
    )


def covering_pr(sha, ref, files):
    """Only a matching Actions PR run can own duplicate codex branch work."""
    if not ref.startswith("refs/heads/codex/") or not files:
        return None
    try:
        repo = os.environ["GITHUB_REPOSITORY"]
        branch = ref.removeprefix("refs/heads/")
        prs = query(
            "pulls", state="open", base="main", head=repo.split("/")[0] + ":" + branch
        )
        (pr,) = prs
        if (
            pr["head"]["sha"] != sha
            or pr["head"]["repo"]["full_name"] != repo
            or pr["head"]["ref"] != branch
            or pr["base"]["ref"] != "main"
        ):
            return None
        base = pr["base"]["sha"]
        # Require identical trees after merging. A PR on a divergent base is
        # a different validation. Never suppress a reverted push-only path.
        if not files.issubset(changes(base, sha)):
            return None
        runs = query(
            "actions/workflows/newsis.yml/runs", event="pull_request", head_sha=sha
        )
        for run in runs["workflow_runs"]:
            if (
                run["head_sha"] == sha
                and run["head_repository"]["full_name"] == repo
                and run["event"] == "pull_request"
                and run["head_branch"] == branch
                and (
                    run["status"] in ("queued", "in_progress")
                    or run["conclusion"] == "success"
                )
                and any(
                    p["number"] == pr["number"]
                    and p["base"]["sha"] == base
                    and p["head"]["sha"] == sha
                    for p in run["pull_requests"]
                )
            ):
                return int(run["id"])
    except (KeyError, TypeError, OSError, ValueError, subprocess.SubprocessError):
        print("::notice::No equivalent PR run confirmed. Keeping push validation.")
    return None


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
            files = changes(payload["before"], sha)
            # Never delegate an uncertain or full comparison.
            p = plan(files)
            delegated = None if p["full"] else covering_pr(sha, ref, files)
            if delegated:
                p["delegated"] = delegated
                p["jobs"] = {job: [] for job in JOBS}
            return p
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
        if p.get("delegated"):
            print(
                f"Duplicate push. See PR run {p['delegated']} for required results.",
                file=out,
            )
        for key, value in p["jobs"].items():
            print(
                f"- Run {key} — " + ", ".join(value)
                if value
                else f"- Skip {key} — "
                + (
                    "covered by PR run"
                    if p.get("delegated")
                    else "no changed inputs or producers"
                ),
                file=out,
            )
