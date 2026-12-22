"""Retire only redundant release checkouts. Run under the delivery lock."""
import gzip
import json
import re
import shutil
import subprocess
import tempfile
from pathlib import Path

ROOT = Path("/opt/newsis-delivery")
REPO = "https://github.com/nirzaf/newsis.lk"
SHA = r"[0-9a-f]{40}"


def output(*args):
    return subprocess.check_output(args, text=True).strip()


def verified(src, sha):
    """Check both the downloaded asset and its contents against this commit."""
    name = f"newsis-{sha}.tar.gz"
    base = f"{REPO}/releases/download/source-{sha}"
    curl = ["curl", "--proto", "=https", "-fsSL", "--max-time", "90"]
    checksum = output(*curl, f"{base}/SHA256SUMS")
    with tempfile.TemporaryDirectory(dir=ROOT) as tmp:
        archive = Path(tmp) / name
        subprocess.run([*curl, "-o", archive, f"{base}/{name}"], check=True)
        if checksum != f"{output('sha256sum', archive).split()[0]}  {name}":
            return False
        original = Path(tmp) / "original.tar"
        subprocess.run(
            ["git", "-C", src, "archive", f"--prefix=newsis-{sha}/", "-o", original, sha],
            check=True,
        )
        with gzip.open(archive) as remote, original.open("rb") as local:
            while chunk := local.read(1024 * 1024):
                if remote.read(len(chunk)) != chunk:
                    return False
            return not remote.read(1)


def in_use(src):
    ids = output("docker", "ps", "-aq").split()
    if not ids:
        return True
    mounts = output("docker", "inspect", "--format", "{{json .Mounts}}", *ids)
    for line in mounts.splitlines():
        for mount in json.loads(line):
            if mount.get("Type") != "bind":
                continue
            path = Path(mount["Source"]).resolve()
            if path.is_relative_to(src) or src.is_relative_to(path):
                return True
    # A stopped service can still reference the checkout on its next start.
    for root in ("newsis/apps/storefront", "medusa", "erpnext", "newsis-field", "qts-sync"):
        for config in (Path("/opt") / root).glob("*.y*ml"):
            if str(src).encode() in config.read_bytes():
                return True
    return False


def retire(work, current, apply=False):
    src = work / "src"
    if not re.fullmatch(SHA + r"-[a-z0-9_]{8}", work.name):
        return False
    sha = work.name[:40]
    if sha == current or work.parent != ROOT or src.resolve() != src:
        return False
    if not (src / ".git").is_dir() or (src / ".git").is_symlink():
        return False
    if json.loads((work / "receipt.json").read_text())["commit"] != sha:
        return False

    def git(*args):
        return output("git", "-C", src, *args)

    if git("remote", "get-url", "origin") != REPO + ".git" or git("rev-parse", "HEAD") != sha:
        return False
    if set(git("for-each-ref", "--format=%(objectname)").splitlines()) != {sha}:
        return False
    # Keep the controller's public receipts alongside its private release record.
    # Any other local addition, ignored file or modification vetoes removal.
    def clean():
        return git("status", "--porcelain", "--ignored", "--untracked-files=all")

    receipts = []
    status = clean()
    for line in status.splitlines():
        if not re.fullmatch(r"\?\? public/assets/newsis-release-[0-9]+-[0-9]+\.txt", line):
            return False
        path = src / line[3:]
        if path.resolve() != path or not re.fullmatch(r"(failed-)?" + SHA, path.read_text().strip()):
            return False
        receipts.append(path)
    if src.is_mount() or any(p.is_mount() for p in src.rglob("*") if p.is_dir()):
        return False
    if in_use(src) or not verified(src, sha):
        return False
    if clean() != status or git("rev-parse", "HEAD") != sha:
        return False
    if (ROOT / "last").read_text().strip() != current or in_use(src):
        return False
    if apply:
        for path in receipts:
            saved = work / path.name
            if saved.exists() or saved.is_symlink():
                return False
            with saved.open("xb") as target:
                target.write(path.read_bytes())
        shutil.rmtree(src)
    print("Retired" if apply else "Verified unused checkout", sha, flush=True)
    return True


def main(apply=False):
    current = (ROOT / "last").read_text().strip()
    if not re.fullmatch(SHA, current):
        raise ValueError("Missing release baseline")
    for record in ROOT.glob("*/receipt.json"):
        try:
            retire(record.parent, current, apply)
        except (OSError, ValueError, KeyError, subprocess.CalledProcessError, EOFError) as exc:
            print("Retaining checkout", record.parent.name, type(exc).__name__, flush=True)


if __name__ == "__main__":
    import fcntl
    import sys

    with (ROOT / "release.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        main(apply=sys.argv[1:] == ["--apply"])
