"""Publish only signed production tags and mirror them atomically to the NEWSIS VPS."""
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
from urllib.request import Request, urlopen

REPO = "nirzaf/newsis.lk"
PACKAGE = "lk.newsis.sales.live"
LIMIT = 80 * 1024 * 1024
PREFIX = "sales-live-v"
APK = "NEWSIS-Sales-Live.apk"


def checked(value, message):
    if not value:
        raise ValueError(message)


def validate(data):
    checked(data.get("package") == PACKAGE, "wrong package")
    code = data["versionCode"]
    minimum = data["minimumVersionCode"]
    checked(type(code) is int and 0 < code < 2**31, "invalid version")
    checked(type(minimum) is int and 0 <= minimum <= code, "invalid minimum")
    checked(re.fullmatch(r"[0-9]+(?:[.][0-9]+){1,3}", data["versionName"]) and
            len(data["versionName"]) <= 32, "invalid version name")
    checked(re.fullmatch("[0-9a-f]{64}", data["sha256"]), "invalid digest")
    checked(type(data["size"]) is int and 0 < data["size"] <= LIMIT, "invalid size")
    return data


def publish(path):
    sdk = Path(os.environ["ANDROID_HOME"]) / "build-tools" / "37.0.0"
    from android_release import inspect_apk, verify_signer
    inspect_apk(path, sdk)
    report = subprocess.check_output([sdk / "apksigner", "verify", "--verbose", "--print-certs", path], text=True)
    verify_signer(report, os.environ["NEWSIS_ANDROID_CERT_SHA256"].replace(":", "").lower())
    info = subprocess.check_output([sdk / "aapt", "dump", "badging", path], text=True)
    code, version = re.search("versionCode='([0-9]+)' versionName='([^']+)'", info).groups()
    tag = PREFIX + code
    data = validate(dict(package=PACKAGE, versionCode=int(code), versionName=version,
                         minimumVersionCode=int(os.getenv("NEWSIS_ANDROID_MINIMUM") or 0),
                         size=path.stat().st_size, sha256=hashlib.sha256(path.read_bytes()).hexdigest()))
    sha = os.environ["GITHUB_SHA"]
    ref = subprocess.check_output(["gh", "api", f"repos/{REPO}/git/ref/heads/main", "--jq", ".object.sha"], text=True)
    checked(ref.strip() == sha, "main moved")
    refs = subprocess.check_output(["gh", "api", f"repos/{REPO}/git/matching-refs/tags/{tag}",
                                   "--jq", ".[].ref"], text=True).splitlines()
    if "refs/tags/" + tag in refs:
        print("Already published. Increment Live versionCode for the next Android release.")
        return
    meta = path.parent / "latest.json"
    meta.write_text(json.dumps(data), encoding="utf-8")
    subprocess.run(["gh", "release", "create", tag, path, meta, "--target", sha, "--latest=false",
                    "--title", "NEWSIS Sales Live " + version, "--notes", "Verified NEWSIS Sales Android update."],
                   check=True)


def fetch(url, limit):
    with urlopen(Request(url, headers={"User-Agent": "NEWSIS-Live-mirror"}), timeout=45) as response:
        checked(response.url.startswith("https://"), "invalid transport")
        content = response.read(limit + 1)
        checked(len(content) <= limit, "oversize response")
        return content


def atomic(path, data):
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as f:
        f.write(data)
        f.flush()
        os.fsync(f.fileno())
    temp = Path(f.name)
    temp.chmod(0o644)
    temp.replace(path)


def mirror(root):
    manifest = root / "latest.json"
    if not manifest.exists():
        atomic(manifest, json.dumps(dict(package=PACKAGE, versionCode=0)).encode())
    previous = json.loads(manifest.read_bytes())
    releases = json.loads(fetch(f"https://api.github.com/repos/{REPO}/releases?per_page=100", 4_000_000))
    codes = {int(r["tag_name"][len(PREFIX):]): r.get("published_at") for r in releases
             if not r["draft"] and not r["prerelease"] and r.get("author", {}).get("login") == "github-actions[bot]"
             and re.fullmatch(PREFIX + "[1-9][0-9]{0,9}", r["tag_name"])}
    if not codes or max(codes) < previous["versionCode"]:
        return
    published = codes[max(codes)]
    if not isinstance(published, str) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z", published):
        published = None
    if max(codes) == previous["versionCode"] and (root / (previous["sha256"] + ".apk")).is_file():
        if published and not previous.get("publishedAt"):
            atomic(manifest, json.dumps(dict(previous, publishedAt=published)).encode())
        return
    base = f"https://github.com/{REPO}/releases/download/{PREFIX}{max(codes)}/"
    data = validate(json.loads(fetch(base + "latest.json", 8192)))
    checked(data["versionCode"] == max(codes), "wrong tag")
    checked(data["versionCode"] != previous["versionCode"] or data == {k: v for k, v in previous.items() if k != "publishedAt"}, "immutable version")
    checked(data["minimumVersionCode"] >= previous.get("minimumVersionCode", 0), "minimum rollback")
    binary = fetch(base + APK, data["size"])
    checked(len(binary) == data["size"] and hashlib.sha256(binary).hexdigest() == data["sha256"], "bad APK")
    atomic(root / (data["sha256"] + ".apk"), binary)
    if published:
        data["publishedAt"] = published
    atomic(manifest, json.dumps(data).encode())
    for old in root.glob("*.apk"):
        if re.fullmatch("[a-f0-9]{64}", old.stem) and old.stem not in (data["sha256"], previous.get("sha256")):
            old.unlink()


if __name__ == "__main__":
    {"publish": publish, "mirror": mirror}[sys.argv[1]](Path(sys.argv[2]))
