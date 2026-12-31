"""Read-only preview of operator-managed paths between two release commits."""
import argparse
import json
import os
import re
import subprocess
import sys
from pathlib import Path

import release


def git(root, *args):
    return subprocess.check_output(["git", "-C", str(root), *args])


def commit(root, value):
    if not re.fullmatch(r"[0-9a-f]{40}", value):
        raise ValueError("Use a verified full 40-character commit SHA.")
    # A tag/tree object is not a deployment commit.
    if git(root, "cat-file", "-t", value).strip() != b"commit":
        raise ValueError("Expected a commit, not a tag, blob or tree.")
    return value


def plan(root, baseline, target):
    baseline, target = commit(root, baseline), commit(root, target)
    git(root, "merge-base", "--is-ancestor", baseline, target)
    changed = git(root, "diff", "--no-renames", "--name-only", "-z", baseline, target, "--")
    paths = [os.fsdecode(p) for p in changed.split(b"\0") if p]
    operator = []
    components = set()
    for path in paths:
        try:
            # No source checkout or VPS evidence: managed exceptions fail closed.
            components.update(release.components([path], src=None))
        except ValueError as exc:
            operator.append({"path": path, "reason": str(exc)})
    return {
        "baseline": baseline, "target": target, "changed_paths": len(paths),
        "operator_review": operator, "other_components": sorted(components),
    }


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("baseline", help="verified production commit, not the parent of main")
    parser.add_argument("target", help="candidate commit")
    parser.add_argument("--repo", type=Path, default=Path.cwd())
    args = parser.parse_args(argv)
    try:
        result = plan(args.repo, args.baseline, args.target)
    except (ValueError, OSError, subprocess.CalledProcessError) as exc:
        print("Invalid or unverifiable release range: " + str(exc), file=sys.stderr)
        return 1
    print(json.dumps(result, indent=2))
    return 2 if result["operator_review"] else 0


if __name__ == "__main__":
    sys.exit(main())
