"""Record checked training APK and exact checkout provenance; no Live signing."""
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
from zipfile import ZipFile

SHA = r"[0-9a-f]{40}"
DIGEST = r"[0-9a-f]{64}"
TRAINING = "lk.newsis.sales"


def require(condition, message):
    if not condition:
        raise ValueError(message)


def training_metadata(badging, signer):
    match = re.search(r"^package: name='([^']+)' versionCode='([0-9]+)' versionName='([^']+)'", badging, re.M)
    require(match and match[1] == TRAINING and "application-debuggable" in badging, "Expected the debug training APK")
    code, version = int(match[2]), match[3]
    require(0 < code < 2**31 and re.fullmatch(r"[0-9]+(?:\.[0-9]+){1,3}", version), "Invalid training version")
    certs = re.findall(r"^.*? certificate SHA-256 digest: ([0-9a-f]{64})$", signer, re.M)
    require(re.search(r"^Number of signers: 1$", signer, re.M) and len(certs) == 1 and "CN=Android Debug" in signer,
            "Expected one verified training debug signer")
    return dict(package=TRAINING, version_code=code, version_name=version, signer_sha256=certs[0])


def identify(apk, sdk, dist):
    info = subprocess.check_output([sdk / "aapt", "dump", "badging", apk], text=True)
    signer = subprocess.check_output([sdk / "apksigner", "verify", "--verbose", "--print-certs", apk], text=True)
    metadata = training_metadata(info, signer)
    with ZipFile(apk) as bundle:
        require(json.loads(bundle.read("assets/capacitor.config.json"))["appId"] == TRAINING,
                "Wrong Capacitor training app ID")
        require(bundle.read("assets/public/index.html") == (dist / "index.html").read_bytes(),
                "Training APK does not contain the current training web bundle")
        training = False
        for name in bundle.namelist():
            if re.fullmatch(r"classes[0-9]*\.dex", name):
                code = bundle.read(name)
                require(b"https://sales.newsis.lk/api/method/" not in code, "Live API endpoint in training APK")
                training |= b"https://saledemo.newsis.lk/api/method/" in code
        require(training, "Missing training API endpoint")
    require(0 < apk.stat().st_size <= 80 * 1024 * 1024, "Invalid APK size")
    return dict(metadata, sha256=hashlib.sha256(apk.read_bytes()).hexdigest(), size=apk.stat().st_size)


def provenance(apk, sdk, dist, env):
    checkout = subprocess.check_output(["git", "rev-parse", "HEAD"], text=True).strip()
    tree = subprocess.check_output(["git", "rev-parse", "HEAD^{tree}"], text=True).strip()
    require(not subprocess.check_output(["git", "status", "--porcelain", "--untracked-files=no"], text=True).strip(),
            "Training build changed tracked source")
    candidate = env["NEWSIS_CANDIDATE_COMMIT"]
    require(all(re.fullmatch(SHA, x) for x in (candidate, checkout, tree)), "Invalid Git provenance")
    run, attempt = int(env["GITHUB_RUN_ID"]), int(env["GITHUB_RUN_ATTEMPT"])
    require(run > 0 and attempt > 0, "Invalid CI run provenance")
    return dict(schema="newsis-training-apk-v1", candidate_commit=candidate, checkout_commit=checkout,
                candidate_tree=tree, run_id=run, run_attempt=attempt, apk=identify(apk, sdk, dist))


if __name__ == "__main__":
    apk, output = map(Path, sys.argv[1:])
    sdk = Path(os.environ["ANDROID_HOME"]) / "build-tools" / "37.0.0"
    output.write_text(json.dumps(provenance(apk, sdk, Path("dist/client"), os.environ), sort_keys=True) + "\n")
