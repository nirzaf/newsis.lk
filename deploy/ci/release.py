"""Root-owned, forced SSH command. No shell, checkout scripts or client-supplied paths."""

import fcntl
import hashlib
import io
import zipfile
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
import time

ROOT = Path("/opt/newsis-delivery")
HERE = Path(__file__).resolve().parent
REPO = "https://github.com/nirzaf/newsis.lk.git"
SITE = "srv2293778.hstgr.cloud"
ERP = Path("/opt/erpnext")
SYNC = Path("/opt/qts-sync")
SHOP = Path("/opt/newsis/apps/storefront")
MEDUSA = Path("/opt/medusa")
DEMO = Path("/opt/newsis-field")
SHA = r"[0-9a-f]{40}"
DIGEST = r"sha256:[0-9a-f]{64}"
ORDER = ("backend", "bridge", "field")


def parse(command):
    if not re.fullmatch(rf"release {SHA}(?: {DIGEST}){{3}}", command):
        raise ValueError(
            "Only a release of an exact commit and three digests is allowed"
        )
    _, sha, *digests = command.split()
    return sha, dict(zip(ORDER, digests))


def components(files):
    selected = set()
    for name in files:
        path = Path(name)
        if (
            path.suffix == ".md"
            or "tests" in path.parts
            or path.name.startswith(("test_", "test-"))
        ):
            continue
        if name.startswith(
            ("deploy/erpnext/", "apps/mail/", "newsis-field-sales/deploy/")
        ) or (
            name.startswith(
                ("apps/", "qts-sync/", "newsis_sidebar/", "newsis-field-sales/")
            )
            and (
                path.name
                in {
                    "compose.yaml",
                    "patches.txt",
                    "pyproject.toml",
                    "nginx.conf",
                    "owner.conf",
                }
                or "migrations" in path.parts
                or "patches" in path.parts
                or ("doctype" in path.parts and path.suffix == ".json")
                or name == "newsis_sidebar/Dockerfile"
            )
        ):
            raise ValueError(f"Operator-managed infrastructure or migration: {name}")
        if name.startswith(("apps/storefront/", "public/")):
            selected.add("shop")
        elif name.startswith("apps/backend/"):
            selected.add("backend")
        elif name in ("qts-sync/checkout.py", "qts-sync/orders.py"):
            selected.add("orders")
        elif (
            name.startswith("qts-sync/")
            and path.suffix != ".py"
            and name != "qts-sync/p0-fixture.cjs"
        ):
            selected.add("bridge")
        elif name.startswith(
            ("newsis_sidebar/newsis_sidebar/", "newsis-field-sales/newsis_field_sales/")
        ):
            selected.update(("erp", "orders"))
        elif name.startswith("newsis-field-sales/") and not name.startswith(
            "newsis-field-sales/apps/mobile/"
        ):
            selected.add("field")
    return selected


def run(*args, cwd=None, **opts):
    return subprocess.run(args, cwd=cwd, check=True, **opts)


def read(*args, cwd=None):
    return run(*args, cwd=cwd, stdout=subprocess.PIPE, text=True).stdout.strip()


def current(sha):
    if read("git", "ls-remote", REPO, "refs/heads/main").split()[0] != sha:
        raise RuntimeError("Superseded main commit")


def atomic(path, data):
    tmp = path.with_name(path.name + ".newsis-new")
    tmp.write_bytes(data)
    tmp.chmod(0o644)
    tmp.replace(path)


def compose(root, *args, **kwargs):
    return run("docker", "compose", *args, cwd=root, **kwargs)


def backup(where, demo):
    where.mkdir(mode=0o700)
    for container, site in [("erpnext-backend-1", SITE)] + (
        [("newsis-field-backend-1", "sales-pilot.local")] if demo else []
    ):
        run(
            "docker",
            "exec",
            container,
            "bench",
            "--site",
            site,
            "backup",
            "--with-files",
            "--ignore-backup-conf",
            stdout=subprocess.DEVNULL,
        )
    for name, user in (("medusa-db-1", "medusa"), ("qts-sync-sync-db-1", "sync")):
        dump = where / (user + ".dump")
        with dump.open("wb") as out:
            run("docker", "exec", name, "pg_dump", "-Fc", "-U", user, user, stdout=out)
        with dump.open("rb") as src:
            run(
                "docker",
                "exec",
                "-i",
                name,
                "pg_restore",
                "--list",
                stdin=src,
                stdout=subprocess.DEVNULL,
            )


def probe(url):
    run(
        "curl",
        "-fsSL",
        "--max-time",
        "12",
        "--retry",
        "5",
        "--retry-all-errors",
        "--retry-delay",
        "3",
        "-o",
        "/dev/null",
        url,
    )


def verify():
    for url in (
        "https://api.newsis.lk/health",
        "https://newsis.lk/health",
        "https://newsis.lk/lk",
        "https://admin.newsis.lk/app/",
        "https://erp.newsis.lk/api/method/ping",
        "https://sales.newsis.lk/",
        "https://saledemo.newsis.lk/",
    ):
        probe(url)
    run("docker", "exec", "qts-sync-orders-1", "sh", "-ec", 'test "$QTS_AUTO_POST" = 0')
    for container, url in (
        ("medusa-app-1", "http://newsis-checkout-stock:3110/health"),
        ("qts-sync-bridge-1", "http://localhost:3100/health"),
    ):
        run(
            "docker",
            "exec",
            container,
            "node",
            "-e",
            f"fetch('{url}',{{signal:AbortSignal.timeout(8000)}}).then(r=>process.exit(r.ok?0:1))",
        )


def pull(name, sha, digest, token):
    image = "ghcr.io/nirzaf/newsis-" + name
    with tempfile.TemporaryDirectory() as config:
        cli = ("docker", "--config", config)
        run(
            *cli,
            "login",
            "ghcr.io",
            "--username",
            "nirzaf",
            "--password-stdin",
            input=token,
            stdout=subprocess.DEVNULL,
        )
        run(*cli, "pull", image + ":" + sha, stdout=subprocess.DEVNULL)
        ref = image + "@" + digest
        available = json.loads(
            read(
                *cli,
                "image",
                "inspect",
                image + ":" + sha,
                "--format",
                "{{json .RepoDigests}}",
            )
        )
        if ref not in available:
            raise RuntimeError("Image digest differs from CI")
        return ref


def extract(image, folder, dest):
    cid = read("docker", "create", "--entrypoint", "/unused", image)
    try:
        run("docker", "cp", cid + ":" + folder, dest)
    finally:
        run("docker", "rm", cid, stdout=subprocess.DEVNULL)


def overlay(root, additions):
    path = root / "compose.override.yaml"
    data = json.loads(path.read_text()) if path.exists() else {"services": {}}
    data["services"].update(additions)
    for service in data["services"].values():
        if "image" in service:
            service["pull_policy"] = "never"
    return path, json.dumps(data, indent=2).encode()


def erp_image(src, sha):
    tag = "newsis/erpnext:ci-" + sha
    # Keep the installed Frappe, ERPNext and HRMS versions fixed.
    dockerfile = b"""FROM newsis/erpnext:field-0.3.0
USER root
RUN rm -rf apps/newsis_sidebar/newsis_sidebar apps/newsis_field_sales
COPY --chown=frappe:frappe newsis_sidebar/newsis_sidebar apps/newsis_sidebar/newsis_sidebar
COPY --chown=frappe:frappe newsis-field-sales/newsis_field_sales apps/newsis_field_sales
USER frappe
RUN env/bin/python -c "import newsis_sidebar.hooks,newsis_field_sales.hooks"
"""
    run(
        "docker",
        "build",
        "--network",
        "none",
        "-q",
        "-t",
        tag,
        "-f",
        "-",
        ".",
        cwd=src,
        input=dockerfile,
    )
    return tag


def start(root, services):
    compose(root, "config", "--quiet")
    compose(
        root,
        "up",
        "-d",
        "--no-deps",
        "--no-build",
        "--pull",
        "never",
        "--force-recreate",
        "--wait",
        "--wait-timeout",
        "210",
        *services,
    )


def activate(files, projects, archive, check=verify):
    """Retain the exact overrides and mounted files, including absent overrides."""
    old = {}
    attempted = []
    for path in files:
        if path.is_symlink():
            raise RuntimeError("Refusing to replace a symbolic link")
        old[path] = path.read_bytes() if path.exists() else None
        if old[path] is not None:
            saved = archive / path.relative_to("/")
            saved.parent.mkdir(parents=True, exist_ok=True)
            saved.write_bytes(old[path])
    try:
        for path, data in files.items():
            atomic(path, data)
        for root, services in projects:
            attempted.append((root, services))
            start(root, services)
        check()
    except BaseException:
        for path, data in old.items():
            if data is None:
                path.unlink(missing_ok=True)
            else:
                atomic(path, data)
        errors = []
        for root, services in reversed(attempted):
            try:
                start(root, services)
            except Exception:
                errors.append(str(root))
        if errors:
            raise RuntimeError("Rollback needs attention: " + ", ".join(errors))
        check()
        raise


def prepare(src, sha, selected, images, work):
    files = {}
    projects = []
    erp = []
    sync = {}
    if "field" in selected:
        for variant in ("live", "training"):
            if not (work / "field" / variant / "index.html").is_file():
                raise RuntimeError("Missing Field Sales build")
    if "erp" in selected or "field" in selected:
        training = {}
        if "erp" in selected:
            mount = f"{src}/newsis-field-sales/newsis_field_sales:/home/frappe/frappe-bench/apps/newsis_field_sales:ro"
            training.update(
                {
                    name: {"volumes": [mount]}
                    for name in ("backend", "scheduler", "worker")
                }
            )
        if "field" in selected:
            training["web"] = {
                "volumes": [f"{work}/field/training:/usr/share/nginx/html:ro"]
            }
        files.update([overlay(DEMO, training)])
        projects.append((DEMO, list(training)))
        # ERP uses an explicit COMPOSE_FILE chain. Preserve all existing overrides.
        conf = ERP / "field-sales.yaml"
        text = conf.read_text()
        if "erp" in selected:
            erp += [
                "backend",
                "queue-short",
                "queue-long",
                "scheduler",
                "frontend",
                "websocket",
            ]
            if "  frontend: *field" not in text:
                text += "\n  frontend: *field\n  websocket: *field\n"
            text, count = re.subn(
                r"(?m)^    image: newsis/erpnext:[^\n]+$",
                "    image: " + images["erp"],
                text,
            )
            if count != 1:
                raise RuntimeError("Unexpected ERP Compose image declaration")
        if "field" in selected:
            erp.append("field-web")
            text, count = re.subn(
                r"(?m)^      - .+:/usr/share/nginx/html:ro$",
                f"      - {work}/field/live:/usr/share/nginx/html:ro",
                text,
            )
            if count != 1:
                raise RuntimeError("Unexpected Field Sales web mount")
        files[conf] = text.encode()
        projects.append((ERP, erp))
    if "orders" in selected:
        for name in ("orders.py", "checkout.py"):
            files[SYNC / name] = (src / "qts-sync" / name).read_bytes()
        files[ERP / "newsis_sidebar/newsis_sidebar/commerce.py"] = (
            src / "newsis_sidebar/newsis_sidebar/commerce.py"
        ).read_bytes()
        for name in ("orders", "newsis-checkout-stock"):
            sync[name] = {"image": images["erp"]}
        sync["orders"]["environment"] = {"QTS_AUTO_POST": "0"}
    if "bridge" in selected:
        sync["bridge"] = {"image": images["bridge"]}
    if sync:
        files.update([overlay(SYNC, sync)])
        projects.append((SYNC, list(sync)))
    if "backend" in selected:
        extract(
            images["backend"],
            "/app/.medusa/server/public/admin",
            work / "original-admin",
        )
        # Branding runs without network or access to production files.
        out = work / "qts-stage"
        out.mkdir()
        os.chown(out, 65534, 65534)
        version = read(
            "docker",
            "run",
            "--rm",
            "--network",
            "none",
            "--user",
            "65534",
            "-v",
            f"{work}/original-admin:/brand/original-admin:ro",
            "-v",
            f"{out}:/brand/qts-stage",
            "-v",
            f"{src}/apps/backend/brand.py:/brand/brand.py:ro",
            "-v",
            f"{src}/apps/backend/english.py:/brand/english.py:ro",
            "-v",
            f"{src}/apps/backend/newsis.png:/brand/newsis.png:ro",
            "-w",
            "/brand",
            "python:3.12-slim",
            "python",
            "-B",
            "/brand/brand.py",
        )
        if not re.fullmatch("qts-[0-9a-f]{16}", version):
            raise RuntimeError("Admin branding failed")
        admin = MEDUSA / "qts-admin"
        if not (admin / version).exists():
            shutil.copytree(out / version, admin / version)
        files[admin / "index.html"] = (out / "index.html").read_bytes()
        files.update([overlay(MEDUSA, {"app": {"image": images["backend"]}})])
        projects.append((MEDUSA, ["app"]))
    if "shop" in selected:
        shop = src / "apps/storefront"
        image = "newsis-shop:" + sha
        # The public Store key stays in the VPS Compose environment.
        run(
            "docker",
            "compose",
            "--project-name",
            "newsis-build-" + sha,
            "--env-file",
            SHOP / ".env",
            "build",
            "storefront",
            cwd=shop,
            stdout=subprocess.DEVNULL,
            stderr=(work / "shop-build.log").open("wb"),
        )
        run("docker", "tag", f"newsis-build-{sha}-storefront:latest", image)
        files.update(
            [
                overlay(
                    SHOP,
                    {
                        "storefront": {
                            "image": image,
                            "volumes": [f"{src}/public:/app/legacy-public:ro"],
                        }
                    },
                )
            ]
        )
        projects.append((SHOP, ["storefront"]))
    return files, projects


def field_bundle(stream, expected, target):
    limit = 64 * 1024 * 1024
    data = stream.read(limit + 1)
    if len(data) > limit or "sha256:" + hashlib.sha256(data).hexdigest() != expected:
        raise ValueError("Field Sales archive checksum mismatch")
    with zipfile.ZipFile(io.BytesIO(data)) as bundle:
        if sum(file.file_size for file in bundle.infolist()) > limit:
            raise ValueError("Oversized Field Sales build")
        for name in bundle.namelist():
            if not name.startswith(("live/", "training/")) or ".." in Path(name).parts:
                raise ValueError("Unexpected Field Sales path")
        bundle.extractall(target)
    for variant in ("training", "live"):
        if not (target / variant / "index.html").is_file():
            raise ValueError("Incomplete Field Sales bundle")


def release(sha, digests, token):
    work = Path(tempfile.mkdtemp(prefix=sha + "-", dir=ROOT))
    field_bundle(sys.stdin.buffer, digests["field"], work / "field")
    current(sha)
    last = (ROOT / "last").read_text().strip()
    if not re.fullmatch(SHA, last):
        raise ValueError("Set a verified baseline")
    if sha == last:
        verify()
        return
    src = work / "src"
    run(
        "git",
        "clone",
        "-q",
        "--no-tags",
        "--single-branch",
        "--branch",
        "main",
        REPO,
        src,
    )
    if read("git", "rev-parse", "HEAD", cwd=src) != sha:
        raise RuntimeError("Main changed while preparing the release")
    run("git", "merge-base", "--is-ancestor", last, sha, cwd=src)
    files = read("git", "diff", "--no-renames", "--name-only", "-z", last, sha, cwd=src)
    selected = components(files.split("\0"))
    print("Releasing", sha, sorted(selected), flush=True)
    if any(p.is_symlink() for p in src.rglob("*")):
        raise ValueError("Symlinks require review")
    images = {
        name: pull(name, sha, digests[name], token)
        for name in ("backend", "bridge")
        if name in selected or name == "backend"
    }
    images["erp"] = (
        erp_image(src, sha)
        if "erp" in selected
        else read(
            "docker", "inspect", "--format", "{{.Config.Image}}", "erpnext-backend-1"
        )
    )
    with (work / "stage.log").open("wb") as log:
        run(
            "bash",
            HERE / "stage.sh",
            src,
            ROOT / "seeds",
            env={
                **os.environ,
                "BACKEND_IMAGE": images["backend"],
                "ERP_IMAGE": images["erp"],
            },
            stdout=log,
            stderr=subprocess.STDOUT,
        )
    print("Staging passed", flush=True)
    if selected:
        archive = work / "backup"
        backup(archive, bool(selected.intersection({"erp", "field"})))
        changes, projects = prepare(src, sha, selected, images, work)
        current(sha)
        activate(changes, projects, archive)
    else:
        current(sha)
        verify()
    receipt = {
        "commit": sha,
        "previous": last,
        "components": sorted(selected),
        "images": images,
        "field_digest": digests["field"],
        "completed": int(time.time()),
    }
    atomic(work / "receipt.json", json.dumps(receipt).encode())
    atomic(ROOT / "last", (sha + "\n").encode())
    print("Healthy", sha, flush=True)


if __name__ == "__main__":
    target, refs = parse(os.environ.get("SSH_ORIGINAL_COMMAND", ""))
    with (ROOT / "release.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        release(target, refs, sys.stdin.buffer.readline(4096))
