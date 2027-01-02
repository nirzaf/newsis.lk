"""Root-owned pull worker. Accept only an active, verified main push from NEWSIS."""

import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import stat
import subprocess
import tempfile
import time
from zipfile import ZipFile, BadZipFile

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
API = "https://api.github.com/repos/nirzaf/newsis.lk"
REQUIRED = {"storefront", "commerce", "field / verify", "policies"}


def github(path):
    return json.loads(read("curl", "-fsS", "--max-time", "25", API + path))


def eligible(sha, info, jobs):
    if not (
        info.get("head_sha") == sha
        and info.get("event") == "push"
        and info.get("head_branch") == "main"
        and info.get("status") == "in_progress"
        and info.get("path") == ".github/workflows/newsis.yml"
        and info.get("head_repository", {}).get("full_name") == "nirzaf/newsis.lk"
    ):
        return False
    states = {job["name"]: job.get("conclusion") or job["status"] for job in jobs}
    return (
        len(jobs) == len(states)
        and states.get("production") == "in_progress"
        and all(states.get(name) == "success" for name in REQUIRED)
    )


def active(sha, number, attempt):
    info = github(f"/actions/runs/{number}")
    jobs = github(f"/actions/runs/{number}/jobs")["jobs"]
    return info["run_attempt"] == attempt and eligible(sha, info, jobs)


def receipt(number, attempt, result):
    location = Path(
        read(
            "docker",
            "inspect",
            "--format",
            '{{range .Mounts}}{{if eq .Destination "/app/legacy-public"}}{{.Source}}{{end}}{{end}}',
            "newsis-shop-storefront-1",
        )
    ).resolve()
    if location != Path("/opt/newsis/public") and not location.is_relative_to(ROOT):
        raise RuntimeError("Unexpected storefront asset mount")
    assets = location / "assets"
    if assets.is_symlink() or not assets.is_dir():
        raise RuntimeError("Missing public assets")
    atomic(assets / f"newsis-release-{number}-{attempt}.txt", (result + "\n").encode())


# The operator installs this controller separately. A checkout cannot create
# this receipt or apply a migration. Recheck the actual database as well.
CENTRE_SCHEMA = (
    "apps/backend/src/modules/storefront/migrations/Migration20261227154120.ts",
    "apps/backend/src/modules/storefront/migrations/Migration20270101213900.ts",
    "apps/backend/src/modules/storefront/migrations/Migration20270102191500.ts",
    "apps/backend/src/modules/storefront/migrations/.snapshot-storefront-centre.json",
    "apps/backend/src/modules/centre-media/migrations/Migration20261227154240.ts",
    "apps/backend/src/modules/centre-media/migrations/Migration20261228175339.ts",
    "apps/backend/src/modules/centre-media/migrations/.snapshot-centre-media.json",
)


# Empty bottle returns. The operator added these DocTypes to both ERP sites.
DOCTYPES = "newsis-field-sales/newsis_field_sales/newsis_field_sales/field_sales/doctype"
BOTTLE_DOCTYPES = (
    "Bottle Inspection",
    "Bottle Inspection Item",
    "Bottle Return",
    "Bottle Return Item",
    "Bottle Return Settings",
    "Bottle Transfer",
    "Bottle Transfer Item",
    "Bottle Type",
    "Bottle Vehicle Warehouse",
)
BOTTLE_SCHEMA = tuple(
    f"{DOCTYPES}/{slug}/{slug}.json"
    for slug in (name.lower().replace(" ", "_") for name in BOTTLE_DOCTYPES)
)
# Single DocTypes have no table of their own.
BOTTLE_CHECK = f"""
import os, sys, frappe
frappe.init(site=sys.argv[1], sites_path=os.path.abspath("sites"))
frappe.connect()
names = {BOTTLE_DOCTYPES!r}
ready = all(
    frappe.db.exists("DocType", name)
    and (name == "Bottle Return Settings" or frappe.db.table_exists(name, cached=False))
    for name in names
)
print("t" if ready else "f")
"""


def reviewed(src, names):
    """The candidate files must match the copies installed by the operator."""
    if src is None:
        return False
    for name in names:
        candidate = src / name
        installed = ROOT / "verified-schema" / name
        if any(not p.is_file() or p.resolve() != p.absolute() for p in (candidate, installed)):
            return False
        if installed.read_bytes() != candidate.read_bytes():
            return False
    return True


def bottles_applied(src):
    return reviewed(src, BOTTLE_SCHEMA) and all(
        read("docker", "exec", container, "env/bin/python", "-c", BOTTLE_CHECK, site) == "t"
        for container, site in (
            ("erpnext-backend-1", SITE),
            ("newsis-field-backend-1", "sales-pilot.local"),
        )
    )


# Field Expense first adoption is a separate operator-controlled operation.
# Both source policy files, the actual mounted observed layer, and an adoption
# receipt must already have been verified by the operator. Never install from
# main, never run reload_doc/migrate here, and never infer readiness from CI.
EXPENSE_NAMES = (
    "Field Expense Settings",
    "Field Expense Category",
    "Field Expense",
    "Field Expense Revision",
)
EXPENSE_SCHEMA = tuple(
    f"{DOCTYPES}/{slug}/{slug}.json"
    for slug in (name.lower().replace(" ", "_") for name in EXPENSE_NAMES)
)
EXPENSE_PROXY = (
    "newsis-field-sales/deploy/production.conf",
    "newsis-field-sales/deploy/sales.conf",
)
EXPENSE_OPERATOR = "operator-evidence/expense-v1"
EXPENSE_STRICT_SCOPE = "field-expense-v2"
EXPENSE_DEFERRED_SCOPE = "field-expense-v3-deferred-device"
EXPENSE_DEFERRED_DECISION = "owner-approved-normal-release-with-deferred-physical-acceptance"
EXPENSE_DEVICE_DEADLINE_SECONDS = 7 * 24 * 60 * 60
EXPENSE_DEVICE_DEADLINE_START = "verified-signed-live-and-authorized-expense-availability"
EXPENSE_BUILD = "newsis-field-sales/apps/mobile/android/app/build.gradle"
EXPENSE_ANDROID = "https://sales.newsis.lk/assets/android/"
EXPENSE_LIVE_ID = "lk.newsis.sales.live"
EXPENSE_TRAINING_ID = "lk.newsis.sales"
EXPENSE_DEVICE_CHECKS = (
    "camera_and_receipt", "offline_save", "restart_recovery", "reconnect_auto_sync",
    "unchanged_replay", "approval_rejection_correction", "identity_revocation_privacy",
    "sales_stock_collections_printing", "disabled_module",
)
EXPENSE_RPC = (
    "expense_snapshot", "expense_submit", "expense_admin", "expense_decide",
    "expense_receipt", "expense_report", "expense_export",
)
EXPENSE_MARKER = ("|" + "|".join(EXPENSE_RPC) + "|").encode()
EXPENSE_CHECK = """
import json, os, sys, frappe
frappe.init(site=sys.argv[1], sites_path=os.path.abspath("sites"))
frappe.connect()
try:
    definitions = json.loads(sys.argv[2])
    ready = frappe.local.site == sys.argv[1]
    for definition in definitions:
        name = definition["name"]
        if not frappe.db.exists("DocType", name):
            ready = False
            continue
        meta = frappe.get_meta(name, cached=False)
        single = bool(definition.get("issingle"))
        ready &= bool(meta.issingle) == single
        ready &= bool(frappe.db.table_exists(name, cached=False)) != single
        ready &= (meta.autoname or "") == (definition.get("autoname") or "")
        fields = {d["fieldname"]: d for d in definition["fields"]}
        ready &= {f.fieldname for f in meta.fields} == set(fields)
        for key, field in fields.items():
            actual = meta.get_field(key)
            if actual is None:
                ready = False
                continue
            for attribute in ("fieldtype", "options", "default"):
                observed = actual.get(attribute)
                expected_value = field.get(attribute)
                ready &= str("" if observed is None else observed) == str("" if expected_value is None else expected_value)
            for attribute in ("reqd", "unique", "read_only"):
                ready &= bool(actual.get(attribute)) == bool(field.get(attribute))
            if not single:
                ready &= bool(frappe.db.has_column(name, key))
            if field.get("unique"):
                # Require a real unique *single-column* index, not a composite
                # index whose first column happens to match.
                indexes = frappe.db.sql(
                    "SELECT INDEX_NAME FROM information_schema.STATISTICS "
                    "WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=%s "
                    "GROUP BY INDEX_NAME HAVING COUNT(*)=1 "
                    "AND MAX(NON_UNIQUE)=0 AND MAX(COLUMN_NAME)=%s",
                    ("tab"+name, key))
                ready &= bool(indexes)
        flags = ("read", "write", "create", "delete", "submit", "cancel",
                 "amend", "share", "export", "import", "print", "email",
                 "report", "select", "if_owner")
        expected = {(p["role"], int(p.get("permlevel") or 0)): tuple(bool(p.get(f)) for f in flags)
                    for p in definition["permissions"]}
        actual = {(p.role, int(p.permlevel or 0)): tuple(bool(p.get(f)) for f in flags) for p in meta.permissions}
        ready &= actual == expected and len(meta.permissions) == len(expected)
    if ready:
        # The installed backend still has the previous app image before
        # activation. Do not import a not-yet-deployed DocType controller.
        # Read actual persisted Single rows, fail on absent/duplicate values,
        # and require explicit disabled state (not a cast default).
        expected_single = {"enabled": "0"}
        if any(f["fieldname"] == "pause_new_entries" for f in definitions[0]["fields"]):
            expected_single["pause_new_entries"] = "0"
        values = frappe.db.sql(
            "SELECT field,value FROM tabSingles WHERE doctype=%s AND field IN (%s,%s)",
            ("Field Expense Settings", "enabled", "pause_new_entries"))
        ready &= len(values) == len(expected_single) and dict(values) == expected_single
    print("t" if ready else "f")
finally:
    frappe.destroy()
"""


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def protected_file(path, boundary, private=False):
    """Trust only the intended operator-owned hierarchy, not just its leaf."""
    if not path.is_relative_to(boundary) or not boundary.is_absolute():
        return False
    try:
        if path.resolve() != path.absolute() or boundary.resolve() != boundary.absolute():
            return False
        mask = 0o077 if private else 0o022
        for directory in (boundary, *(p for p in path.parents if p != boundary and p.is_relative_to(boundary))):
            mode = directory.lstat()
            if not stat.S_ISDIR(mode.st_mode) or mode.st_uid != os.geteuid() or mode.st_mode & mask:
                return False
        mode = path.lstat()
        if not stat.S_ISREG(mode.st_mode) or mode.st_uid != os.geteuid() or mode.st_mode & mask:
            return False
        return not private or stat.S_IMODE(mode.st_mode) in (0o400, 0o600)
    except (OSError, RuntimeError):
        return False


def public_copy(a, a_root, b, b_root):
    return protected_file(a, a_root) and protected_file(b, b_root) and a.read_bytes() == b.read_bytes()


def private_evidence(item):
    if not isinstance(item, dict) or set(item) != {"path", "sha256"}:
        return None
    relative, checksum = item["path"], item["sha256"]
    if not isinstance(relative, str) or Path(relative).is_absolute() or not isinstance(checksum, str) or not re.fullmatch(r"[0-9a-f]{64}", checksum):
        return None
    path = ROOT / relative
    if (not path.is_relative_to(ROOT / EXPENSE_OPERATOR)
            or not protected_file(path, ROOT, private=True) or not path.stat().st_size
            or digest(path) != checksum):
        return None
    return path


def expense_policy_from_prior(prior, candidate):
    marker = b"|sales_exposure|outlet_identity"
    addition = ("|" + "|".join(EXPENSE_RPC)).encode()
    original = prior.read_bytes()
    return (original.count(marker) == 1 and addition not in original
            and original.replace(marker, b"|sales_exposure" + addition + b"|outlet_identity", 1)
            == candidate.read_bytes())


def expense_method_line(path):
    lines = [line for line in path.read_bytes().splitlines()
             if line.lstrip().startswith(b"location ~ ^/api/method/")]
    if len(lines) == 1 and lines[0].count(EXPENSE_MARKER) == 1:
        return lines[0]
    return None


def expense_versions(src):
    source = src / EXPENSE_BUILD
    if not protected_file(source, src):
        return None
    text = source.read_text()
    codes = re.findall(r"^\s*versionCode = live \? ([0-9]+) : ([0-9]+)\s*$", text, re.M)
    names = re.findall(r'^\s*versionName = live \? "([0-9.]+)" : "([0-9.]+)"\s*$', text, re.M)
    if len(codes) != 1 or len(names) != 1:
        return None
    live, training = map(int, codes[0])
    lv, tv = names[0]
    if not (0 < live < 2**31 and 0 < training < 2**31
            and all(re.fullmatch(r"[0-9]+(?:\.[0-9]+){1,3}", v) for v in names[0])):
        return None
    return {
        "live": dict(package=EXPENSE_LIVE_ID, version_code=live, version_name=lv),
        "training": dict(package=EXPENSE_TRAINING_ID, version_code=training, version_name=tv),
    }


def expense_feed():
    data = json.loads(read("curl", "-fsSL", "--max-time", "12", EXPENSE_ANDROID + "latest.json"))
    code = data.get("versionCode")
    name = data.get("versionName")
    checksum = data.get("sha256")
    size = data.get("size")
    minimum = data.get("minimumVersionCode")
    if (data.get("package") != EXPENSE_LIVE_ID or type(code) is not int or code < 1
            or not isinstance(name, str) or not re.fullmatch(r"[0-9]+(?:\.[0-9]+){1,3}", name)
            or not isinstance(checksum, str) or not re.fullmatch(r"[0-9a-f]{64}", checksum)
            or type(size) is not int or not 0 < size <= 80 * 1024 * 1024
            or type(minimum) is not int or not 0 <= minimum <= code):
        raise ValueError("Existing public Android feed is invalid")
    return dict(package=EXPENSE_LIVE_ID, versionCode=code, versionName=name,
                sha256=checksum, size=size, minimumVersionCode=minimum)


def expense_candidate(src, receipt):
    candidate = receipt.get("candidate")
    versions = expense_versions(src)
    if (not isinstance(candidate, dict) or set(candidate) != {"commit", "tree", "live", "training"}
            or versions is None or any(candidate.get(k) != v for k, v in versions.items())
            or any(type(candidate[k].get("version_code")) is not int for k in ("live", "training"))):
        return None
    revision, tree = candidate["commit"], candidate["tree"]
    if not all(isinstance(x, str) and re.fullmatch(SHA, x) for x in (revision, tree)):
        return None
    if (read("git", "rev-parse", "HEAD^{tree}", cwd=src) != tree
            or read("git", "rev-parse", revision + "^{tree}", cwd=src) != tree
            or read("git", "status", "--porcelain", "--untracked-files=no", cwd=src)):
        return None
    # A normal merge preserves the reviewed branch as ancestry and its exact
    # final tree. Any later source movement requires a fresh receipt and APK.
    run("git", "merge-base", "--is-ancestor", revision, "HEAD", cwd=src)
    feed = expense_feed()
    if receipt.get("prior_live_feed") != feed or versions["live"]["version_code"] <= feed["versionCode"]:
        return None
    return candidate


def all_checked(value, keys):
    return isinstance(value, dict) and set(value) == set(keys) and all(v is True for v in value.values())


def expense_acceptance_evidence(candidate, receipt, evidence):
    """Bind actual protected acceptance and fresh recovery records to this maintenance."""
    maintenance = receipt.get("maintenance")
    if not isinstance(maintenance, dict) or set(maintenance) != {"not_before", "not_after", "adopted_at", "approval"}:
        return False
    start, end, adopted = (maintenance[k] for k in ("not_before", "not_after", "adopted_at"))
    now = int(time.time())
    if (not all(type(x) is int for x in (start, end, adopted))
            or not 0 < start <= adopted <= now <= end
            or private_evidence(maintenance["approval"]) is None):
        return False
    bindings = {"candidate_commit": candidate["commit"], "candidate_tree": candidate["tree"]}
    for key, site in (("live_backup_restore", SITE), ("training_backup_restore", "sales-pilot.local")):
        document = json.loads(evidence[key].read_text())
        backup, restore = document.get("backup_completed_at"), document.get("restore_completed_at")
        expected_checks = {"database": True, "public_files": True, "private_files": True,
                           "isolated_restore": True, "rollback_points_preserved": True}
        digests = document.get("backup_sha256")
        if (document.get("scope") != "expense-backup-restore-v1" or document.get("site") != site
                or any(document.get(k) != v for k,v in bindings.items())
                or not all(type(x) is int for x in (backup, restore))
                or not start <= backup <= restore <= adopted
                or not all_checked(document.get("checks"), expected_checks)
                or not isinstance(digests, dict) or set(digests) != {"database", "public_files", "private_files"}
                or not all(isinstance(v, str) and re.fullmatch(r"[0-9a-f]{64}", v) for v in digests.values())
                or private_evidence(document.get("proof")) is None):
            return False
    for key, scope in (("isolated_acceptance", "expense-isolated-acceptance-v1"),
                       ("gateway_acceptance", "expense-gateway-acceptance-v1")):
        document = json.loads(evidence[key].read_text())
        completed = document.get("completed_at")
        if (document.get("scope") != scope or any(document.get(k) != v for k,v in bindings.items())
                or document.get("passed") is not True or type(completed) is not int
                or not 0 < completed <= adopted or private_evidence(document.get("proof")) is None):
            return False
    return True


def physical_android_verified(candidate, path, adopted_at):
    record = json.loads(path.read_text())
    if (record.get("scope") != "expense-physical-training-v1"
            or record.get("candidate_commit") != candidate["commit"]
            or record.get("candidate_tree") != candidate["tree"]
            or not all_checked(record.get("checks"), EXPENSE_DEVICE_CHECKS)
            or record.get("device_scope") != "dedicated-synthetic-training"
            or type(record.get("completed_at")) is not int
            or not 0 < record["completed_at"] <= adopted_at
            or private_evidence(record.get("proof")) is None):
        return False
    checked = training_candidate_verified(candidate, record.get("apk"), record.get("provenance"))
    return checked is not None and record.get("installed_apk") == checked["apk"]


def training_candidate_verified(candidate, apk_reference, provenance_reference):
    """Verify retained actual CI training bytes, NOT an installed device."""
    apk = private_evidence(apk_reference)
    provenance_path = private_evidence(provenance_reference)
    if apk is None or provenance_path is None or apk.suffix != ".apk" or apk.stat().st_size > 80 * 1024 * 1024:
        return None
    provenance = json.loads(provenance_path.read_text())
    if not isinstance(provenance, dict):
        return None
    tested = provenance.get("apk")
    if (provenance.get("schema") != "newsis-training-apk-v1"
            or not candidate_provenance(candidate, provenance)
            or not isinstance(tested, dict) or any(tested.get(k) != v for k, v in candidate["training"].items())
            or type(tested.get("version_code")) is not int or type(tested.get("size")) is not int
            or tested.get("sha256") != digest(apk) or tested.get("size") != apk.stat().st_size
            or not isinstance(tested.get("signer_sha256"), str) or not re.fullmatch(r"[0-9a-f]{64}", tested["signer_sha256"])):
        return None
    # CI used aapt/apksigner. Retain the exact actual training bytes, distinct
    # from later proof of a physical installation.
    with ZipFile(apk) as bundle:
        if not {"AndroidManifest.xml", "assets/capacitor.config.json", "assets/public/index.html"} <= set(bundle.namelist()):
            return None
        config = bundle.getinfo("assets/capacitor.config.json")
        if not 0 < config.file_size <= 65536:
            return None
        if json.loads(bundle.read(config))["appId"] != EXPENSE_TRAINING_ID:
            return None
        if not bundle.getinfo("assets/public/index.html").file_size:
            return None
    return provenance


def candidate_provenance(candidate, provenance):
    return (isinstance(provenance, dict)
            and provenance.get("candidate_commit") == candidate["commit"]
            and provenance.get("candidate_tree") == candidate["tree"]
            and isinstance(provenance.get("checkout_commit"), str)
            and re.fullmatch(SHA, provenance["checkout_commit"]) is not None
            and all(type(provenance.get(k)) is int and provenance[k] > 0 for k in ("run_id", "run_attempt")))


def exact_candidate_ci(candidate, provenance, artifacts, members):
    """Check the actual public GitHub run, not a locally asserted green flag."""
    number, attempt = provenance["run_id"], provenance["run_attempt"]
    run = github(f"/actions/runs/{number}")
    if not (run.get("id") == number and run.get("run_attempt") == attempt
            and run.get("head_sha") == candidate["commit"]
            and run.get("event") == "pull_request"
            and run.get("path") == ".github/workflows/newsis.yml"
            and run.get("status") == "completed" and run.get("conclusion") == "success"
            and run.get("repository", {}).get("full_name") == "nirzaf/newsis.lk"
            and run.get("head_repository", {}).get("full_name") == "nirzaf/newsis.lk"):
        return False
    jobs = github(f"/actions/runs/{number}/attempts/{attempt}/jobs")["jobs"]
    states = {job["name"]: job.get("conclusion") for job in jobs}
    if len(jobs) != len(states) or not all(states.get(name) == "success" for name in REQUIRED):
        return False
    # Bind retained artifact ZIP bytes to the actual GitHub run's SHA-256
    # digests, including the precise files within them. Never fetch an
    # unsigned Live APK from a PR (only metadata is a PR artifact).
    if not isinstance(artifacts, dict) or set(artifacts) != set(members):
        return False
    listed = github(f"/actions/runs/{number}/artifacts")["artifacts"]
    for name, expected_members in members.items():
        item = artifacts[name]
        if not isinstance(item, dict) or set(item) != {"id", "archive"} or type(item["id"]) is not int:
            return False
        matches = [a for a in listed if a.get("name") == name and a.get("id") == item["id"]]
        archive_path = private_evidence(item["archive"])
        if (len(matches) != 1 or archive_path is None or archive_path.suffix != ".zip"
                or not 0 < archive_path.stat().st_size <= 120 * 1024 * 1024
                or matches[0].get("digest") != "sha256:" + digest(archive_path)
                or matches[0].get("size_in_bytes") != archive_path.stat().st_size):
            return False
        with ZipFile(archive_path) as archive:
            for basename, protected in expected_members.items():
                files = [info for info in archive.infolist() if not info.is_dir() and Path(info.filename).name == basename]
                if (protected is None or len(files) != 1 or files[0].file_size != protected.stat().st_size
                        or hashlib.sha256(archive.read(files[0])).hexdigest() != digest(protected)):
                    return False
    return True


def deferred_android_authorized(candidate, path, maintenance):
    """An explicit reviewed exception to timing ONLY; physical status stays pending."""
    record = json.loads(path.read_text())
    if not isinstance(record, dict) or set(record) != {
            "scope", "candidate_commit", "candidate_tree", "decision", "physical_status",
            "approved_at", "deadline_seconds", "deadline_start", "owner_approval", "independent_review", "post_release_plan",
            "training_apk", "training_provenance", "live_provenance", "ci_artifacts"}:
        return False
    adopted, end = maintenance["adopted_at"], maintenance["not_after"]
    approved = record["approved_at"]
    if (record["scope"] != "expense-deferred-physical-v1"
            or record["decision"] != EXPENSE_DEFERRED_DECISION
            or record["physical_status"] != "pending-post-release"
            or record["candidate_commit"] != candidate["commit"] or record["candidate_tree"] != candidate["tree"]
            or type(approved) is not int or not 0 < approved <= adopted <= int(time.time()) <= end
            or type(record["deadline_seconds"]) is not int or record["deadline_seconds"] != EXPENSE_DEVICE_DEADLINE_SECONDS
            or record["deadline_start"] != EXPENSE_DEVICE_DEADLINE_START
            or private_evidence(record["owner_approval"]) is None
            or private_evidence(record["independent_review"]) is None):
        return False
    plan_path = private_evidence(record["post_release_plan"])
    live_path = private_evidence(record["live_provenance"])
    if plan_path is None or live_path is None:
        return False
    plan = json.loads(plan_path.read_text())
    if (not isinstance(plan, dict) or set(plan) != {"scope", "candidate_commit", "candidate_tree",
            "live", "deadline_seconds", "deadline_start", "checks", "disable_and_recover"}
            or plan["scope"] != "expense-post-release-device-plan-v1"
            or plan["candidate_commit"] != candidate["commit"] or plan["candidate_tree"] != candidate["tree"]
            or plan["live"] != candidate["live"]
            or type(plan["deadline_seconds"]) is not int or plan["deadline_seconds"] != EXPENSE_DEVICE_DEADLINE_SECONDS
            or plan["deadline_start"] != EXPENSE_DEVICE_DEADLINE_START
            or plan["checks"] != {key: "pending" for key in EXPENSE_DEVICE_CHECKS}
            or private_evidence(plan["disable_and_recover"]) is None):
        return False
    training = training_candidate_verified(candidate, record["training_apk"], record["training_provenance"])
    live = json.loads(live_path.read_text())
    if (training is None or not isinstance(live, dict)
            or live.get("schema") != "newsis-live-unsigned-apk-v1"
            or not candidate_provenance(candidate, live)
            or any(live[k] != training[k] for k in ("checkout_commit", "run_id", "run_attempt"))):
        return False
    metadata = live.get("apk")
    if (not isinstance(metadata, dict) or set(metadata) != {
            "package", "version_code", "version_name", "sha256", "size", "signed", "debug"}
            or any(metadata.get(k) != v for k, v in candidate["live"].items())
            or type(metadata.get("version_code")) is not int
            or metadata["signed"] is not False or metadata["debug"] is not False
            or not isinstance(metadata["sha256"], str) or not re.fullmatch(r"[0-9a-f]{64}", metadata["sha256"])
            or type(metadata["size"]) is not int or not 0 < metadata["size"] <= 80 * 1024 * 1024):
        return False
    # This proves the CI build and the explicit deferral decision, not signed
    # Live distribution or any physical-device outcome.
    return exact_candidate_ci(candidate, live, record["ci_artifacts"], {
        "newsis-field-training": {
            "app-debug.apk": private_evidence(record["training_apk"]),
            "training-apk-provenance.json": private_evidence(record["training_provenance"]),
        },
        "newsis-live-build-provenance": {"live-apk-provenance.json": live_path},
    })


def expense_adopted(src):
    managed = EXPENSE_SCHEMA + EXPENSE_PROXY
    if not reviewed(src, managed) or not all(
        protected_file(ROOT / "verified-schema" / name, ROOT)
        and protected_file(src / name, src)
        for name in managed
    ):
        return False
    live_raw = ERP / "field-live/production.conf"
    live_observed = ERP / "field-live/observed.conf"
    training = DEMO / "sales.conf"
    receipt_path = ROOT / EXPENSE_OPERATOR / "adoption.json"
    if not protected_file(receipt_path, ROOT, private=True):
        return False
    try:
        receipt = json.loads(receipt_path.read_text())
        definitions = [json.loads((src / path).read_text()) for path in EXPENSE_SCHEMA]
        if tuple(d["name"] for d in definitions) != EXPENSE_NAMES:
            return False
        if tuple(d.get("doctype") for d in definitions) != ("DocType",) * 4:
            return False
        if receipt.get("scope") not in (EXPENSE_STRICT_SCOPE, EXPENSE_DEFERRED_SCOPE) or receipt.get("controller_sha256") != digest(Path(__file__)):
            return False
        if receipt.get("files") != {name: digest(src / name) for name in managed}:
            return False
        prior = receipt.get("prior_policy")
        if not isinstance(prior, dict) or set(prior) != {"live", "training", "observed"}:
            return False
        old_live, old_training, old_observed = (private_evidence(prior[k]) for k in ("live", "training", "observed"))
        observed_receipt = private_evidence(receipt.get("observed_policy"))
        if any(p is None for p in (old_live, old_training, old_observed, observed_receipt)):
            return False
        if not (public_copy(src / EXPENSE_PROXY[0], src, live_raw, ERP)
                and public_copy(src / EXPENSE_PROXY[1], src, training, DEMO)
                and protected_file(live_observed, ERP)
                and observed_receipt.read_bytes() == live_observed.read_bytes()
                and expense_policy_from_prior(old_live, live_raw)
                and expense_policy_from_prior(old_training, training)
                and expense_policy_from_prior(old_observed, live_observed)):
            return False
        line = expense_method_line(live_raw)
        if (line is None or expense_method_line(live_observed) != line
                or expense_method_line(training) is None
                or b"location ^~ /assets/android/" not in live_observed.read_bytes()
                or b"location = /_field-signal" not in live_observed.read_bytes()):
            return False
        evidence = receipt.get("evidence")
        deferred = receipt["scope"] == EXPENSE_DEFERRED_SCOPE
        if deferred:
            # The alternative specifically depends on the independently
            # verified new-entry-only pause capability, not global disable.
            pause = [f for f in definitions[0]["fields"] if f.get("fieldname") == "pause_new_entries"]
            if (len(pause) != 1 or pause[0].get("fieldtype") != "Check" or str(pause[0].get("default")) != "0"):
                return False
        required = {"live_backup_restore", "training_backup_restore",
                    "isolated_acceptance", "gateway_acceptance",
                    "deferred_android" if deferred else "physical_android"}
        if not isinstance(evidence, dict) or set(evidence) != required:
            return False
        verified = {key: private_evidence(value) for key, value in evidence.items()}
        if any(value is None for value in verified.values()):
            return False
        candidate = expense_candidate(src, receipt)
        if candidate is None or not expense_acceptance_evidence(candidate, receipt, verified):
            return False
        if deferred:
            if not deferred_android_authorized(candidate, verified["deferred_android"], receipt["maintenance"]):
                return False
        elif not physical_android_verified(candidate, verified["physical_android"],
                                           receipt["maintenance"]["adopted_at"]):
            return False
        for container, policy in (("erpnext-field-web-1", live_observed),
                                  ("newsis-field-web-1", training)):
            mounts = json.loads(read("docker", "inspect", "--format", "{{json .Mounts}}", container))
            mounted = [m for m in mounts if m.get("Destination") == "/etc/nginx/conf.d/default.conf"]
            if len(mounted) != 1 or mounted[0].get("Type") != "bind" or mounted[0].get("RW") is not False or mounted[0].get("Source") != str(policy):
                return False
            report = read("docker", "exec", container, "sha256sum", "/etc/nginx/conf.d/default.conf").split()
            if not report or report[0] != digest(policy):
                return False
            read("docker", "exec", container, "nginx", "-t")
        return all(
            read("docker", "exec", container, "env/bin/python", "-c", EXPENSE_CHECK, site,
                 json.dumps(definitions)) == "t"
            for container, site in (("erpnext-backend-1", SITE),
                                    ("newsis-field-backend-1", "sales-pilot.local"))
        )
    except (KeyError, TypeError, ValueError, OSError, BadZipFile, subprocess.CalledProcessError):
        return False


def expense_acceptance_summary():
    """Record the actual reviewed route in the private immutable release receipt."""
    path = ROOT / EXPENSE_OPERATOR / "adoption.json"
    if not protected_file(path, ROOT, private=True):
        raise RuntimeError("Missing protected expense adoption receipt")
    adoption = json.loads(path.read_text())
    summary = {
        "scope": adoption["scope"],
        "candidate_commit": adoption["candidate"]["commit"],
        "candidate_tree": adoption["candidate"]["tree"],
        "physical_status": ("pending-post-release" if adoption["scope"] == EXPENSE_DEFERRED_SCOPE
                            else "verified-training"),
        "adoption_receipt_sha256": digest(path),
    }
    if adoption["scope"] == EXPENSE_DEFERRED_SCOPE:
        evidence = private_evidence(adoption["evidence"]["deferred_android"])
        if evidence is None:
            raise RuntimeError("Missing protected deferred acceptance evidence")
        deferred = json.loads(evidence.read_text())
        summary["deadline_seconds"] = deferred["deadline_seconds"]
        summary["deadline_start"] = deferred["deadline_start"]
        # A signed mirror and authorized activation have not happened inside
        # this app deployment receipt. Do not invent an absolute deadline.
        summary["deadline_status"] = "pending-verified-availability"
    return summary


# One operator-owned adoption, not a general gateway installer. These reviewed
# digests bind both candidate policies and the actual observability/APK overlay.
# Any future proxy edits remain under their existing, fail-closed review gates.
BOTTLE_READ_BASE = "5f975300f0a2a658ff4aa2521806f6469054773d"
BOTTLE_READ_SHA = {
    "live": "b9a13f24e967c746264d31eb51ceca08baec827ee5ad1cbeb1aa8d8ea120ce1e",
    "training": "1d9191507120a5eb71624e82bd3370f2f94b2f0e163ff8bc899f9a0b590db85d",
    "observed": "a5f9c6d378f983e5f70eac26ec63c62c29056e7df326d5e2e76306f0496c93f7",
}
BOTTLE_READ_FILES = {*EXPENSE_PROXY, "deploy/ci/release.py",
                     "deploy/ci/test_bottle_gateway.py", "deploy/ci/bottle-read-gateway.md",
                     "deploy/ci/test-bottle-gateway.sh", "deploy/ci/check.sh",
                     "docs/release-notes/CHANGELOG.md"}


def bottle_read_candidate(files, src):
    paths = set(files) - {""}
    if src is None or not set(EXPENSE_PROXY) <= paths <= BOTTLE_READ_FILES:
        return False
    return all(protected_file(src / path, src) and digest(src / path) == BOTTLE_READ_SHA[key]
               for path, key in zip(EXPENSE_PROXY, ("live", "training")))


def bottle_read_adoption(src):
    """Read back host evidence; never install, reload nginx, or access bottle data."""
    scope = "bottle-desk-get-v1"
    evidence = ROOT / "operator-evidence" / scope
    approval = evidence / "approved.json"
    if not protected_file(approval, ROOT, private=True):
        raise ValueError("Bottle desk read routes require separate operator adoption")
    raw, training, observed = ERP / "field-live/production.conf", DEMO / "sales.conf", ERP / "field-live/observed.conf"
    try:
        record = json.loads(approval.read_text())
        valid = ((ROOT / "last").read_text().strip() == BOTTLE_READ_BASE
                 and record == {"scope": scope, "previous_release": BOTTLE_READ_BASE, "policies": BOTTLE_READ_SHA,
                            "controller": digest(Path(__file__))}
                 and all(public_copy(src / n, src, ROOT / "verified-schema" / n, ROOT) for n in EXPENSE_PROXY)
                 and public_copy(src / EXPENSE_PROXY[0], src, raw, ERP)
                 and public_copy(src / EXPENSE_PROXY[1], src, training, DEMO)
                 and protected_file(observed, ERP)
                 and [digest(raw), digest(training), digest(observed)] ==
                     [BOTTLE_READ_SHA[k] for k in ("live", "training", "observed")])
        if not valid:
            raise ValueError("Bottle desk read-route evidence does not match")
        for container, policy in (("erpnext-field-web-1", observed), ("newsis-field-web-1", training)):
            dest = "/etc/nginx/conf.d/default.conf"
            mounts = json.loads(read("docker", "inspect", "--format", "{{json .Mounts}}", container))
            matches = [m for m in mounts if m.get("Destination") == dest]
            if (len(matches) != 1 or matches[0].get("Type") != "bind" or matches[0].get("RW") is not False
                    or matches[0].get("Source") != str(policy)
                    or read("docker", "exec", container, "sha256sum", dest).split()[0] != digest(policy)):
                raise ValueError("Bottle desk read-route mount mismatch")
            read("docker", "exec", container, "nginx", "-t")
    except (KeyError, TypeError, IndexError, OSError, subprocess.CalledProcessError) as exc:
        raise ValueError("Bottle desk read-route adoption not verified") from exc
    return {"scope": scope, "policies": BOTTLE_READ_SHA, "approval": digest(approval)}


def expense_paths_changed(files, src):
    if bottle_read_candidate(files, src):
        return False
    if any(name in EXPENSE_SCHEMA or name == EXPENSE_PROXY[1] for name in files):
        return True
    if EXPENSE_PROXY[0] in files and src is not None:
        proxy = src / EXPENSE_PROXY[0]
        return proxy.is_file() and any(rpc.encode() in proxy.read_bytes() for rpc in EXPENSE_RPC)
    return False


def expense_http_status(url, workspace=None):
    args = ["curl", "-sS", "--max-time", "12", "-o", "/dev/null", "-w", "%{http_code}"]
    if workspace:
        args += ["-H", "X-Newsis-Workspace: " + workspace]
    return read(*args, url)


def expense_verify_existing_mirror(feed):
    result = read("curl", "-fsSL", "--head", "--max-time", "12",
                  EXPENSE_ANDROID + feed["sha256"] + ".apk")
    # The last HTTP block is the actual current package, not a redirect or
    # a successful SPA fallback. No new APK is published by this check.
    last = re.split(r"\r?\n\r?\n", result.strip())[-1]
    if (not re.match(r"HTTP/[^ ]+ 200(?: |\r?\n)", last)
            or not re.search(r"(?im)^Content-Length:\s*" + str(feed["size"]) + r"\s*$", last)
            or not re.search(r"(?im)^Content-Type:\s*application/vnd\.android\.package-archive\s*$", last)):
        raise RuntimeError("Existing verified Android mirror is no longer accessible")


def expense_verify_relay_listener():
    # Existing relay has only a POST handler. GET 501 from within the actual
    # gateway proves the previously configured listener is reachable without
    # emitting fabricated telemetry. The public GET remains forbidden.
    reply = subprocess.run(
        ["docker", "exec", "erpnext-field-web-1", "wget", "-S", "-O", "/dev/null",
         "-T", "5", "http://172.30.109.2:4320/_field-signal"],
        capture_output=True, text=True, timeout=12)
    if not re.search(r"HTTP/1\.[01] 501 Unsupported method", reply.stderr):
        raise RuntimeError("Existing telemetry relay is no longer reachable")


def expense_after_activation(src):
    verify()
    # Read actual mounted config, DB metadata and the same protected receipt
    # again after service recreation. Guest-only HTTP probes have no sale,
    # collection, expense or telemetry side effects.
    if not expense_adopted(src):
        raise RuntimeError("Field Expense protection changed during activation")
    api = "/api/method/newsis_field_sales.api.v1.expense_snapshot"
    for origin, workspace in (("https://sales.newsis.lk", "production"),
                              ("https://saledemo.newsis.lk", "training")):
        if expense_http_status(origin + api, workspace) not in ("401", "403"):
            raise RuntimeError("Expense guest denial or actual gateway reload failed")
        if expense_http_status(origin + "/api/method/frappe.client.get", workspace) != "404":
            raise RuntimeError("Unexpected generic Frappe API exposure")
    if expense_http_status("https://sales.newsis.lk" + api, "training") != "403":
        raise RuntimeError("Live workspace isolation failed")
    # GET must remain denied for the POST-only telemetry route, and the
    # previously published Android binary must remain accessible.
    if expense_http_status("https://sales.newsis.lk/_field-signal") not in ("403", "405"):
        raise RuntimeError("Observed telemetry gateway route changed")
    expense_verify_relay_listener()
    expense_verify_existing_mirror(expense_feed())


def centre_applied(src):
    return reviewed(src, CENTRE_SCHEMA) and read(
        "docker", "exec", "medusa-db-1", "psql", "-X", "-U", "medusa", "-d", "medusa",
        "-Atc", """SELECT count(distinct name) = 5
            AND to_regclass('public.storefront_access') IS NOT NULL
            AND to_regclass('public.storefront_revision') IS NOT NULL
            AND to_regclass('public.centre_asset') IS NOT NULL
            AND to_regclass('public.centre_image_setting') IS NOT NULL
            AND to_regclass('public."IDX_centre_image_setting_revision_unique"') IS NOT NULL
            AND to_regclass('public.storefront_social_post') IS NOT NULL
            AND to_regclass('public.storefront_social_connection') IS NOT NULL
            AND to_regclass('public."IDX_storefront_social_post_idempotency_key_unique"') IS NOT NULL
            FROM mikro_orm_migrations WHERE name IN
            ('Migration20261227154120','Migration20261227154240','Migration20261228175339','Migration20270101213900','Migration20270102191500')"""
    ) == "t"


# The restricted workspace is dormant until a separately approved operator
# installs this single empty journal. Source/CI cannot create approval or schema.
CONFIDENTIAL_SCHEMA = f"{DOCTYPES}/confidential_sales_request/confidential_sales_request.json"
CONFIDENTIAL_SHA = "32f38d5595393a9d0757d78cfd74e10b51840f05ac1ac4149813b7f668b4f605"
CONFIDENTIAL_SCOPE = "confidential-journal-dormant-v1"
CONFIDENTIAL_SITES = (("erpnext-backend-1", SITE), ("newsis-field-backend-1", "sales-pilot.local"))
CONFIDENTIAL_CHECK = r"""
import json, os, sys, frappe
site, candidate = sys.argv[1], json.loads(sys.argv[2])
frappe.init(site=site, sites_path=os.path.abspath("sites"))
frappe.connect()
try:
    name = "Confidential Sales Request"
    ready = (candidate["name"] == name
        and "newsis_confidential_sales" not in frappe.conf
        and not frappe.db.exists("Role", {"role_name": ["in", [
            "NEWSIS Customer Sales & Receivables", "NEWSIS Confidential Posting Service"]]})
        and not frappe.db.exists("Role Profile", "NEWSIS Sales & Receivables - No Cost")
        and frappe.db.exists("DocType", name)
        and frappe.db.table_exists(name, cached=False))
    if ready:
        doc = frappe.get_doc("DocType", name)
        meta = frappe.get_meta(name, cached=False)
        fields = candidate["fields"]
        keys = ("fieldname", "label", "fieldtype", "options", "default")
        flagkeys = ("reqd", "read_only", "unique", "permlevel")
        def simplified(f):
            return tuple(str(f.get(k) or "") for k in keys) + tuple(int(f.get(k) or 0) for k in flagkeys)
        flags = ("read", "write", "create", "delete", "submit", "cancel", "amend", "report", "export",
                 "import", "share", "print", "email", "select", "if_owner", "permlevel")
        def permissions(rows):
            return sorted((p.get("role"), *(int(p.get(k) or 0) for k in flags)) for p in rows)
        columns = frappe.db.get_table_columns(name)
        indexes = frappe.db.sql("SHOW INDEX FROM `tabConfidential Sales Request`", as_dict=True)
        unique = {r["Key_name"] for r in indexes if not r["Non_unique"] and r["Column_name"] == "request_id"}
        ready = bool(
            doc.module == candidate["module"] and doc.autoname == candidate["autoname"]
            and int(doc.track_changes or 0) == candidate["track_changes"]
            and not doc.issingle and not doc.istable and not doc.is_submittable
            and [simplified(f) for f in doc.fields] == [simplified(f) for f in fields]
            and permissions(doc.permissions) == permissions(candidate["permissions"])
            and permissions(meta.permissions) == permissions(candidate["permissions"])
            and all(f["fieldname"] in columns for f in fields)
            and any(sum(r["Key_name"] == key for r in indexes) == 1 for key in unique)
            and not frappe.db.exists("Custom DocPerm", {"parent": name})
            and not frappe.db.exists("Custom Field", {"dt": name})
            and not frappe.db.exists("Property Setter", {"doc_type": name})
            and frappe.db.count(name) == 0)
    print("t" if ready else "f")
finally:
    frappe.destroy()
"""


def confidential_evidence(item):
    """The approval and adoption are protected operator evidence, never checkout files."""
    if not isinstance(item, dict) or set(item) != {"path", "sha256"}:
        return None
    relative, checksum = item["path"], item["sha256"]
    if (not isinstance(relative, str) or Path(relative).is_absolute()
            or not isinstance(checksum, str) or not re.fullmatch(r"[0-9a-f]{64}", checksum)):
        return None
    path = ROOT / relative
    boundary = ROOT / "operator-evidence" / CONFIDENTIAL_SCOPE
    if not path.is_relative_to(boundary) or not protected_file(path, ROOT, private=True):
        return None
    return path if path.stat().st_size and digest(path) == checksum else None


def confidential_adopted(src):
    """Fail closed on absent, active, changed or unreviewed journal adoption."""
    if src is None:
        return None
    source, installed = src / CONFIDENTIAL_SCHEMA, ROOT / "verified-schema" / CONFIDENTIAL_SCHEMA
    controller = src / "deploy/ci/release.py"
    receipt = ROOT / "operator-evidence" / CONFIDENTIAL_SCOPE / "adoption.json"
    try:
        if not (public_copy(source, src, installed, ROOT)
                and digest(source) == CONFIDENTIAL_SHA
                and protected_file(controller, src)
                and digest(controller) == digest(Path(__file__))
                and protected_file(receipt, ROOT, private=True)
                and protected_file(ROOT / "last", ROOT)):
            return None
        tree = read("git", "rev-parse", "HEAD^{tree}", cwd=src)
        last = (ROOT / "last").read_text().strip()
        if not re.fullmatch(SHA, tree) or not re.fullmatch(SHA, last):
            return None
        context = dict(scope=CONFIDENTIAL_SCOPE, previous_release=last, candidate_tree=tree,
                       controller_sha256=digest(controller), schema_sha256=CONFIDENTIAL_SHA)
        evidence = json.loads(receipt.read_text())
        if set(evidence) != {*context, "approval", "sites", "adopted_at"} or any(evidence[k] != v for k, v in context.items()):
            return None
        approval = confidential_evidence(evidence["approval"])
        if approval is None:
            return None
        consent = json.loads(approval.read_text())
        sites = {site for _, site in CONFIDENTIAL_SITES}
        required = {*context, "sites", "not_before", "not_after", "approved_at", "decision", "authorization_ref"}
        if (set(consent) != required or any(consent[k] != v for k, v in context.items())
                or consent["decision"] != "owner-approved-dormant-schema-only"
                or confidential_evidence(consent["authorization_ref"]) is None
                or set(consent["sites"]) != sites
                or not all(type(v) is int for v in (consent["approved_at"], consent["not_before"],
                                                    consent["not_after"], evidence["adopted_at"]))
                or not 0 < consent["not_before"] <= consent["approved_at"] <= evidence["adopted_at"] <= int(time.time()) <= consent["not_after"]):
            return None
        if not isinstance(evidence["sites"], dict) or set(evidence["sites"]) != sites:
            return None
        for container, site in CONFIDENTIAL_SITES:
            path = confidential_evidence(evidence["sites"][site])
            if path is None:
                return None
            result = json.loads(path.read_text())
            flags = ("restore_verified", "idempotent_reload_verified", "other_schema_unchanged",
                     "roles_config_unchanged", "metadata_match", "unique_index_verified")
            exact = {*context, "site", "backup_sha256", "adopted_at", "before_journal", "after_journal_rows", "proof", *flags}
            if (set(result) != exact or any(result[k] != v for k, v in context.items())
                    or result["site"] != site
                    or type(result["after_journal_rows"]) is not int or result["after_journal_rows"] != 0
                    or result["before_journal"] not in ("absent", "already_empty_exact")
                    or not isinstance(result["backup_sha256"], str) or not re.fullmatch(r"[0-9a-f]{64}", result["backup_sha256"])
                    or type(result["adopted_at"]) is not int or not consent["approved_at"] <= result["adopted_at"] <= evidence["adopted_at"]
                    or any(result[k] is not True for k in flags) or confidential_evidence(result["proof"]) is None):
                return None
            # Read-only actual metadata and dormant-state attestation at the host.
            if read("docker", "exec", container, "env/bin/python", "-c", CONFIDENTIAL_CHECK,
                    site, source.read_text()) != "t":
                return None
        return {**context, "receipt_sha256": digest(receipt), "adopted_at": evidence["adopted_at"]}
    except (KeyError, TypeError, ValueError, OSError, subprocess.CalledProcessError):
        return None


def components(files, src=None):
    selected = set()
    files = tuple(files)
    if any(name in CENTRE_SCHEMA for name in files):
        if not centre_applied(src):
            raise ValueError("Operator-managed Storefront Centre migration not verified")
        selected.add("backend")
    if any(name in BOTTLE_SCHEMA for name in files):
        if not bottles_applied(src):
            raise ValueError("Operator-managed bottle return DocTypes not verified")
        selected.update(("erp", "orders"))
    bottle_reads = bottle_read_candidate(files, src)
    if bottle_reads:
        bottle_read_adoption(src)
    expense_change = expense_paths_changed(files, src)
    confidential_change = CONFIDENTIAL_SCHEMA in files
    if confidential_change:
        if expense_change or any(name in CENTRE_SCHEMA or name in BOTTLE_SCHEMA for name in files):
            raise ValueError("Confidential journal requires a separately scoped adoption")
        if not confidential_adopted(src):
            raise ValueError("Operator-managed dormant confidential journal adoption not verified")
        selected.update(("erp", "orders"))
    if expense_change:
        if not expense_adopted(src):
            raise ValueError("Operator-managed Field Expense schema/gateway adoption not verified")
        if any(name in EXPENSE_SCHEMA for name in files):
            selected.update(("erp", "orders"))
    for name in files:
        if bottle_reads and name in EXPENSE_PROXY:
            continue
        if name in CENTRE_SCHEMA or name in BOTTLE_SCHEMA or (confidential_change and name == CONFIDENTIAL_SCHEMA):
            continue
        if expense_change and (name in EXPENSE_SCHEMA or name in EXPENSE_PROXY):
            continue
        path = Path(name)
        # An operator must already have installed this exact proxy policy.
        # Never install a proxy change from the repository.
        if name == "newsis-field-sales/deploy/production.conf" and src is not None:
            installed = ERP / "field-live/production.conf"
            candidate = src / name
            if (candidate.is_file() and not candidate.is_symlink()
                    and installed.is_file() and installed.read_bytes() == candidate.read_bytes()):
                continue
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
        # The web app bundles apps/mobile/src, so only the native project is skipped.
        elif name.startswith("newsis-field-sales/") and not name.startswith(
            "newsis-field-sales/apps/mobile/android/"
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


def build(name, sha, src):
    context = {
        "backend": "apps/backend",
        "bridge": "qts-sync",
        "field": "newsis-field-sales",
    }[name]
    image = f"newsis-{name}:ci-{sha}"
    extra = ["-f", HERE / "field.Dockerfile"] if name == "field" else []
    run("docker", "build", "-q", "-t", image, *extra, src / context)
    return image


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
    dockerfile = b"""FROM newsis/erpnext:insights-3.52.2
USER root
RUN rm -rf apps/newsis_sidebar/newsis_sidebar apps/newsis_field_sales
COPY --chown=frappe:frappe newsis_sidebar/newsis_sidebar apps/newsis_sidebar/newsis_sidebar
COPY --chown=frappe:frappe newsis-field-sales/newsis_field_sales apps/newsis_field_sales
USER frappe
RUN env/bin/python -c "import insights,newsis_sidebar.hooks,newsis_field_sales.hooks"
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


def activate(files, projects, archive, check=verify, rollback_check=None):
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
        (rollback_check or check)()
        raise


def prepare(src, sha, selected, images, work):
    files = {}
    projects = []
    erp = []
    sync = {}
    if "field" in selected:
        extract(images["field"], "/field", work / "field")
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
            "-f", "compose.yaml",
            "build",
            *(["--build-arg", "VITE_NEWSIS_TELEMETRY=1"] if (SHOP / "observability.yaml").is_file() else []),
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


def already_verified_bottle_read(sha):
    """A retried delivery of the exact adopted read-route release also retains sources."""
    for path in ROOT.glob(f"{sha}-*/receipt.json"):
        if not protected_file(path, ROOT):
            continue
        try:
            record = json.loads(path.read_text())
            adoption = record.get("bottle_read_gateway") or {}
            if (record.get("commit") == sha and record.get("previous") == BOTTLE_READ_BASE
                    and adoption.get("scope") == "bottle-desk-get-v1"
                    and adoption.get("policies") == BOTTLE_READ_SHA):
                return True
        except (OSError, ValueError, AttributeError, TypeError):
            continue
    return False


def release(sha, number, attempt):
    """Return whether successful delivery must preserve every existing source checkout."""
    work = Path(tempfile.mkdtemp(prefix=sha + "-", dir=ROOT))
    current(sha)
    last = (ROOT / "last").read_text().strip()
    if not re.fullmatch(SHA, last):
        raise ValueError("Set a verified baseline")
    if sha == last:
        verify()
        return already_verified_bottle_read(sha)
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
    files = read("git", "diff", "--no-renames", "--name-only", "-z", last, sha, cwd=src).split("\0")
    expense_change = expense_paths_changed(files, src)
    selected = components(files, src)
    bottle_summary = bottle_read_adoption(src) if bottle_read_candidate(files, src) else None
    expense_summary = expense_acceptance_summary() if expense_change else None
    confidential_summary = confidential_adopted(src) if CONFIDENTIAL_SCHEMA in files else None
    if CONFIDENTIAL_SCHEMA in files and not confidential_summary:
        raise RuntimeError("Dormant confidential journal adoption no longer verified")
    print("Releasing", sha, sorted(selected), flush=True)
    if any(p.is_symlink() for p in src.rglob("*")):
        raise ValueError("Symlinks require review")
    images = {
        name: build(name, sha, src)
        for name in ("backend", "bridge", "field")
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
        if not active(sha, number, attempt):
            raise RuntimeError("Production job no longer active")
        if expense_change:
            # The controller holds release.lock for this entire normal
            # delivery. Repeat the actual adoption gate immediately before
            # activation, after all lengthy image/staging/backup preparation.
            if not expense_adopted(src) or expense_acceptance_summary() != expense_summary:
                raise RuntimeError("Field Expense adoption no longer verified before activation")
            def check_expense_activation():
                expense_after_activation(src)
                if expense_acceptance_summary() != expense_summary:
                    raise RuntimeError("Field Expense adoption evidence changed during activation")
            activate(changes, projects, archive, check=check_expense_activation,
                     rollback_check=verify)
        elif confidential_summary:
            if confidential_adopted(src) != confidential_summary:
                raise RuntimeError("Confidential journal adoption changed before activation")
            def check_confidential_activation():
                verify()
                if confidential_adopted(src) != confidential_summary:
                    raise RuntimeError("Confidential journal is no longer dormant after activation")
            activate(changes, projects, archive, check=check_confidential_activation, rollback_check=verify)
        else:
            activate(changes, projects, archive)
    else:
        current(sha)
        if expense_change:
            if not active(sha, number, attempt):
                raise RuntimeError("Production job no longer active")
            expense_after_activation(src)
            if expense_acceptance_summary() != expense_summary:
                raise RuntimeError("Field Expense adoption evidence changed during activation")
        else:
            verify()
    receipt = {
        "commit": sha,
        "previous": last,
        "components": sorted(selected),
        "images": images,
        "run": number,
        "attempt": attempt,
        "completed": int(time.time()),
    }
    if confidential_summary:
        if not active(sha, number, attempt) or confidential_adopted(src) != confidential_summary:
            raise RuntimeError("Confidential journal adoption changed before recording release")
        receipt["confidential_journal_adoption"] = confidential_summary
    if bottle_summary:
        if not active(sha, number, attempt) or bottle_read_adoption(src) != bottle_summary:
            raise RuntimeError("Bottle desk gateway evidence changed before recording release")
        receipt["bottle_read_gateway"] = bottle_summary
    if expense_change:
        receipt["expense_acceptance"] = expense_summary
    atomic(work / "receipt.json", json.dumps(receipt).encode())
    atomic(ROOT / "last", (sha + "\n").encode())
    control = Path("/etc/newsis-observability/control")
    try:
        if control.is_dir():
            atomic(control / "release", f"{sha} production-{number}-{attempt}\n".encode())
    except OSError:
        print("Warning: failed to refresh telemetry release metadata", flush=True)
    print("Healthy", sha, flush=True)
    # The narrowly adopted read gateway does not perform the normal component
    # backup. Preserve all existing source rollback points on this release.
    return bool(bottle_summary)


def poll():
    """Return whether optional source retirement is allowed after a published receipt."""
    sha = read("git", "ls-remote", REPO, "refs/heads/main").split()[0]
    if not re.fullmatch(SHA, sha):
        raise RuntimeError("Invalid main revision")
    info = github(
        "/actions/workflows/newsis.yml/runs?branch=main&event=push&per_page=1"
    )["workflow_runs"]
    if not info or info[0]["status"] != "in_progress" or info[0]["head_sha"] != sha:
        return
    number, attempt = int(info[0]["id"]), int(info[0]["run_attempt"])
    marker = ROOT / "attempt"
    key = f"{number}-{attempt}"
    if marker.exists() and marker.read_text().strip() == key:
        return
    if not active(sha, number, attempt):
        return
    atomic(marker, key.encode())
    try:
        retain_all_sources = release(sha, number, attempt)
    except Exception:
        receipt(number, attempt, "failed-" + sha)
        raise
    receipt(number, attempt, sha)
    return not retain_all_sources


if __name__ == "__main__":
    with (ROOT / "release.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        retirement_allowed = poll()
    cleanup = HERE / "retire_source.py"
    if retirement_allowed and cleanup.is_file():
        # Retention is independent of release health. Keep files on any uncertainty.
        subprocess.run(["python3", "-I", cleanup, "--apply"], check=False)
