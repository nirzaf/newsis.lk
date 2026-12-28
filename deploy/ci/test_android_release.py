import json
import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from zipfile import ZipFile

import android_release as release


class AndroidReleaseTest(unittest.TestCase):
    def test_only_one_approved_certificate(self):
        digest = "a" * 64
        line = f"V3.0 Signer: certificate SHA-256 digest: {digest}\n"
        report = "Number of signers: 1\n" + line
        release.verify_signer(report, digest)
        for bad in (report + line, report.replace("signers: 1", "signers: 2"),
                    report.replace(digest, "b" * 64), report + "CN=Android Debug", ""):
            with self.assertRaises(SystemExit):
                release.verify_signer(bad, digest)

    @patch.dict(os.environ, {}, clear=True)
    def test_no_fallback_signer(self):
        with self.assertRaisesRegex(SystemExit, "Missing NEWSIS_ANDROID"):
            release.sign(None, None, None)

    @patch("android_release.subprocess.run")
    @patch("android_release.subprocess.check_output")
    def test_live_identity_and_endpoint(self, output, run):
        live = "https://sales.newsis.lk/api/method/"
        demo = "https://saledemo.newsis.lk/api/method/"
        label = "application-label:'NEWSIS Sales Live'"
        info = f"package: name='{release.LIVE_ID}' versionCode='9'\n{label}\n"
        with tempfile.TemporaryDirectory() as tmp:
            apk = Path(tmp) / "fixture.apk"

            def inspect(badging=info, app=release.LIVE_ID, api=live):
                output.return_value = badging
                with ZipFile(apk, "w") as archive:
                    archive.writestr("assets/capacitor.config.json", json.dumps({"appId": app}))
                    archive.writestr("assets/public/index.html", "fixture")
                    archive.writestr("classes.dex", api)
                release.inspect_apk(apk, Path(tmp))

            inspect()
            for case in (dict(badging=info.replace(release.LIVE_ID, "lk.newsis.sales")),
                         dict(badging=info + "application-debuggable"),
                         dict(app="lk.newsis.sales"), dict(api=live + demo), dict(api="")):
                with self.assertRaises(SystemExit):
                    inspect(**case)
            run.assert_called_once()
