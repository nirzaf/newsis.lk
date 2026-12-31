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


    def test_live_candidate_metadata_rejects_training_debug_and_invalid_version(self):
        info = f"package: name='{release.LIVE_ID}' versionCode='29' versionName='2.10.0'"
        self.assertEqual(release.live_candidate_metadata(info),
                         dict(package=release.LIVE_ID, version_code=29, version_name="2.10.0"))
        for bad in (info + "\napplication-debuggable", info.replace(release.LIVE_ID,"lk.newsis.sales"),
                    info.replace("29","0"), info.replace("2.10.0","invalid")):
            with self.assertRaises(SystemExit):
                release.live_candidate_metadata(bad)

    @patch("android_release.subprocess.run")
    @patch("android_release.subprocess.check_output")
    def test_live_candidate_provenance_is_metadata_only_and_tree_bound(self, output, run):
        from types import SimpleNamespace
        from hashlib import sha256
        info = f"package: name='{release.LIVE_ID}' versionCode='29' versionName='2.10.0'\napplication-label:'NEWSIS Sales Live'\n"
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            apk = root / "fixture.apk"
            dist = root / "dist"
            dist.mkdir()
            (dist / "index.html").write_text("fixture")
            with ZipFile(apk, "w") as archive:
                archive.writestr("assets/capacitor.config.json",json.dumps({"appId":release.LIVE_ID}))
                archive.writestr("assets/public/index.html","fixture")
                archive.writestr("classes.dex","https://sales.newsis.lk/api/method/")
            env={"NEWSIS_CANDIDATE_COMMIT":"a"*40,"GITHUB_RUN_ID":"1234","GITHUB_RUN_ATTEMPT":"1"}
            output.side_effect=[info,"b"*40,"c"*40,""]
            run.side_effect=[SimpleNamespace(returncode=0),SimpleNamespace(returncode=1)]
            checked=release.live_candidate_provenance(apk, root, dist, env)
            self.assertEqual(checked["candidate_commit"], "a"*40)
            self.assertEqual(checked["candidate_tree"], "c"*40)
            self.assertEqual(checked["apk"]["sha256"], sha256(apk.read_bytes()).hexdigest())
            self.assertFalse(checked["apk"]["signed"])
            self.assertFalse(checked["apk"]["debug"])
            output.side_effect=[info,"b"*40,"c"*40," M file"]
            run.side_effect=[SimpleNamespace(returncode=0),SimpleNamespace(returncode=1)]
            with self.assertRaisesRegex(SystemExit,"tracked source"):
                release.live_candidate_provenance(apk, root, dist, env)
            output.side_effect=[info]
            run.side_effect=[SimpleNamespace(returncode=0),SimpleNamespace(returncode=0)]
            with self.assertRaisesRegex(SystemExit,"unsigned"):
                release.live_candidate_provenance(apk,root,dist,env)
