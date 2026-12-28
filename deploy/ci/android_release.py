"""Check a NEWSIS Live build, then sign on a separate trusted runner."""

import base64
import hashlib
import json
import os
import re
import subprocess
import sys
import tempfile
from pathlib import Path
from zipfile import ZipFile

LIVE_ID = "lk.newsis.sales.live"


def check(condition, message):
    if not condition:
        raise SystemExit(message)


def inspect_apk(apk, sdk):
    info = subprocess.check_output([sdk / "aapt", "dump", "badging", apk], text=True)
    check(info.startswith(f"package: name='{LIVE_ID}' "), "Wrong Android application ID")
    check("application-debuggable" not in info, "Refusing a debuggable APK")
    check("application-label:'NEWSIS Sales Live'" in info, "Unexpected application label")
    with ZipFile(apk) as bundle:
        config = json.loads(bundle.read("assets/capacitor.config.json"))
        check(config["appId"] == LIVE_ID, "Wrong Capacitor app ID")
        check(bundle.read("assets/public/index.html"), "Missing web app")
        live = False
        for name in bundle.namelist():
            if re.fullmatch(r"classes[0-9]*\.dex", name):
                data = bundle.read(name)
                check(b"saledemo.newsis.lk" not in data, "Training server in Live APK")
                live |= b"https://sales.newsis.lk/api/method/" in data
        check(live, "Missing production API endpoint")
    subprocess.run([sdk / "zipalign", "-c", "-P", "16", "4", apk], check=True)


def verify_signer(report, expected):
    # Build Tools 37 uses "V3.0 Signer:" instead of "Signer #1".
    digests = re.findall(r"^.*? certificate SHA-256 digest: ([0-9a-f]{64})$", report, re.M)
    check(re.search(r"^Number of signers: 1$", report, re.M) and digests == [expected]
          and "CN=Android Debug" not in report, "Signed APK has an unexpected signer")


def sign(apk, sdk, destination):
    required = ("KEYSTORE_BASE64", "KEY_ALIAS", "STORE_PASSWORD", "KEY_PASSWORD", "CERT_SHA256")
    missing = [key for key in required if not os.getenv("NEWSIS_ANDROID_" + key)]
    check(not missing, "Missing NEWSIS_ANDROID_ settings: " + ", ".join(missing))
    expected = os.environ["NEWSIS_ANDROID_CERT_SHA256"].replace(":", "").lower()
    check(re.fullmatch("[a-f0-9]{64}", expected), "Invalid release certificate digest")
    alias = os.environ["NEWSIS_ANDROID_KEY_ALIAS"]
    check(alias.lower() != "androiddebugkey", "Debug key refused")
    with tempfile.TemporaryDirectory() as directory:
        store = Path(directory) / "release.jks"
        candidate = Path(directory) / "candidate.apk"
        store.write_bytes(base64.b64decode(os.environ.pop("NEWSIS_ANDROID_KEYSTORE_BASE64"), validate=True))
        cert = subprocess.run(
            ["keytool", "-exportcert", "-keystore", store, "-alias", alias,
             "-storepass:env", "NEWSIS_ANDROID_STORE_PASSWORD"], capture_output=True
        )
        check(cert.returncode == 0 and hashlib.sha256(cert.stdout).hexdigest() == expected,
              "Keystore access failed or certificate does not match approved signer")
        result = subprocess.run(
            [sdk / "apksigner", "sign", "--ks", store, "--ks-key-alias", alias,
             "--ks-pass", "env:NEWSIS_ANDROID_STORE_PASSWORD",
             "--key-pass", "env:NEWSIS_ANDROID_KEY_PASSWORD",
             "--v4-signing-enabled", "false", "--out", candidate, apk],
            capture_output=True,
        )
        check(result.returncode == 0, "APK signing failed. Check the release key and passwords.")
        report = subprocess.check_output(
            [sdk / "apksigner", "verify", "--verbose", "--print-certs", candidate], text=True
        )
        verify_signer(report, expected)
        destination.mkdir()
        out = destination / "NEWSIS-Sales-Live.apk"
        out.write_bytes(candidate.read_bytes())
        digest = hashlib.sha256(out.read_bytes()).hexdigest()
        out.with_suffix(".apk.sha256").write_text(f"{digest}  {out.name}\n")
        print(f"Verified signed Live APK SHA-256 {digest}")


if __name__ == "__main__":
    command, filename = sys.argv[1:]
    source = Path(filename)
    tools = Path(os.environ["ANDROID_HOME"]) / "build-tools" / "37.0.0"
    inspect_apk(source, tools)
    if command == "sign":
        check(os.environ.get("NEWSIS_ANDROID_LIVE_ID") == LIVE_ID,
              "Confirm the Live application ID in GitHub before enabling signing")
        sign(source, tools, Path("signed"))
    else:
        check(command == "verify", "Expected verify or sign")
        with ZipFile(source) as archive:
            check(archive.read("assets/public/index.html") == Path("dist/client/index.html").read_bytes(),
                  "APK does not contain the current production web bundle")
