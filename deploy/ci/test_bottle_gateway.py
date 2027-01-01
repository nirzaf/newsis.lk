"""The desk gets exactly two read routes. The release worker verifies but never installs them."""
import hashlib
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import release


class BottleGateway(unittest.TestCase):
    root = Path(__file__).resolve().parents[2]
    source = root / "newsis-field-sales/newsis_field_sales/newsis_field_sales"

    def test_upstream_read_contract_and_workspace_scope(self):
        for endpoint in ("desk", "report"):
            self.assertIn(f'@frappe.whitelist(methods=["GET"])\ndef bottle_{endpoint}(',
                          (self.source / "api/v1.py").read_text())
            self.assertIn("authorized(MANAGER, STOCK, ACCOUNTS)",
                          (self.source / "bottles.py").read_text().split(f"def {endpoint}(", 1)[1].split("\ndef ", 1)[0])
        for i, name in enumerate(release.EXPENSE_PROXY):
            base = "da44159fd06201976ef440fc9729422c0a9430b16c9dd080f8c496169ef0f375" if not i else "7aa6d69a78537cbbb5b779ccaead158ffc42e6e92a20337e12c4018f43c3a160"
            result = (self.root / name).read_bytes()
            addition = b"".join(
                b" location = /api/method/newsis_field_sales.api.v1." + rpc + b" {\n"
                b"   if ($request_method != GET) { return 405; }\n"
                + (b'   if ($http_x_newsis_workspace != "production") { return 403; }\n' if not i else b"")
                + b"   proxy_pass $api;\n }\n" for rpc in (b"bottle_desk", b"bottle_report"))
            self.assertEqual(result.count(addition), 1)
            self.assertEqual(hashlib.sha256(result.replace(addition, b"")).hexdigest(), base)

    def test_exact_candidate_isolated_from_expense_and_generic_adoption(self):
        with tempfile.TemporaryDirectory() as tmp:
            src = Path(tmp).resolve()
            files = release.EXPENSE_PROXY
            for name in files:
                (src / name).parent.mkdir(parents=True, exist_ok=True)
                (src / name).write_bytes((self.root / name).read_bytes())
            self.assertTrue(release.bottle_read_candidate(files, src))
            self.assertFalse(release.bottle_read_candidate(files, None))
            self.assertFalse(release.bottle_read_candidate(files[:1], src))
            self.assertTrue(release.expense_paths_changed(files + release.EXPENSE_SCHEMA, src))
            self.assertFalse(release.bottle_read_candidate(files + ("other.py",), src))
            with patch.object(release, "ROOT", src):
                with self.assertRaisesRegex(ValueError, "separate operator"):
                    release.components(files, src)
            (src / files[0]).write_bytes((src / files[0]).read_bytes() + b"# drift\n")
            self.assertFalse(release.bottle_read_candidate(files, src))
            self.assertTrue(release.expense_paths_changed(files, src))

    def test_operator_receipt_mounted_bytes_and_previous_release(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp).resolve(); src = root / "src"; erp = root / "erp"; demo = root / "demo"
            raws = [erp / "field-live/production.conf", demo / "sales.conf", erp / "field-live/observed.conf"]
            for i, path in enumerate(raws):
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_bytes((self.root / release.EXPENSE_PROXY[i]).read_bytes() if i < 2 else b"synthetic overlay")
                if i < 2:
                    for origin in (src, root / "verified-schema"):
                        f = origin / release.EXPENSE_PROXY[i]; f.parent.mkdir(parents=True, exist_ok=True)
                        f.write_bytes(path.read_bytes())
            checksums = dict(zip(("live", "training", "observed"), map(release.digest, raws)))
            (root / "last").write_text(release.BOTTLE_READ_BASE)
            evidence = root / "operator-evidence/bottle-desk-get-v1/approved.json"
            evidence.parent.mkdir(parents=True)
            for d in (evidence.parent, evidence.parent.parent): d.chmod(0o700)
            record = {"scope": "bottle-desk-get-v1", "policies": checksums, "previous_release": release.BOTTLE_READ_BASE,
                      "controller": release.digest(Path(release.__file__))}
            evidence.write_text(json.dumps(record)); evidence.chmod(0o600)
            wrong_mount = []
            def runner(*args):
                container = args[2] if args[1] == "exec" else args[-1]
                policy = raws[2] if container == "erpnext-field-web-1" else raws[1]
                if args[1] == "inspect":
                    return json.dumps([{"Source": str(policy), "Destination": "/etc/nginx/conf.d/default.conf",
                                        "Type": "bind", "RW": bool(wrong_mount)}])
                if args[3] == "sha256sum": return release.digest(policy) + "  default.conf"
                self.assertEqual(args[3:], ("nginx", "-t")); return ""
            with patch.multiple(release, ROOT=root, ERP=erp, DEMO=demo, BOTTLE_READ_SHA=checksums), \
                    patch.object(release, "read", side_effect=runner):
                self.assertEqual(release.components(release.EXPENSE_PROXY, src), set())
                wrong_mount.append(True)
                with self.assertRaises(ValueError): release.bottle_read_adoption(src)
                wrong_mount.clear()
                (root / "last").write_text("0"*40)
                with self.assertRaises(ValueError): release.bottle_read_adoption(src)
                (root / "last").write_text(release.BOTTLE_READ_BASE)
                evidence.chmod(0o644)
                with self.assertRaises(ValueError): release.bottle_read_adoption(src)
                evidence.chmod(0o600); raws[2].write_bytes(b"drift")
                with self.assertRaises(ValueError): release.bottle_read_adoption(src)

    def test_exact_read_gateway_skips_optional_retirement_on_success_or_retry(self):
        sha = "b" * 40
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp).resolve()
            (root / "last").write_text(sha)
            path = root / (sha + "-abcdefgh") / "receipt.json"
            path.parent.mkdir()
            with patch.object(release, "ROOT", root), patch.object(release, "current"), \
                    patch.object(release, "verify"):
                self.assertFalse(release.release(sha, 10, 1))
                path.write_text(json.dumps({"commit": sha, "previous": release.BOTTLE_READ_BASE,
                    "bottle_read_gateway": {"scope": "bottle-desk-get-v1", "policies": release.BOTTLE_READ_SHA}}))
                self.assertTrue(release.release(sha, 10, 2))
                path.write_text(json.dumps({"commit": sha, "previous": "a" * 40,
                    "bottle_read_gateway": {"scope": "bottle-desk-get-v1", "policies": release.BOTTLE_READ_SHA}}))
                self.assertFalse(release.release(sha, 10, 3))
            for attempt, retain, expected in ((1, True, False), (2, False, True)):
                info = {"id": 10, "run_attempt": attempt, "status": "in_progress", "head_sha": sha}
                with patch.object(release, "ROOT", root), \
                        patch.object(release, "read", return_value=sha + "\trefs/heads/main"), \
                        patch.object(release, "github", return_value={"workflow_runs": [info]}), \
                        patch.object(release, "active", return_value=True), \
                        patch.object(release, "release", return_value=retain), \
                        patch.object(release, "receipt") as receipt:
                    self.assertIs(release.poll(), expected)
                    receipt.assert_called_once_with(10, attempt, sha)
            info = {"id": 10, "run_attempt": 3, "status": "in_progress", "head_sha": sha}
            with patch.object(release, "ROOT", root), \
                    patch.object(release, "read", return_value=sha + "\trefs/heads/main"), \
                    patch.object(release, "github", return_value={"workflow_runs": [info]}), \
                    patch.object(release, "active", return_value=True), \
                    patch.object(release, "release", side_effect=ValueError("failed gate")), \
                    patch.object(release, "receipt") as receipt:
                with self.assertRaisesRegex(ValueError, "failed gate"):
                    release.poll()
                receipt.assert_called_once_with(10, 3, "failed-" + sha)
