import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import release


class Delivery(unittest.TestCase):
    def test_only_live_main_push(self):
        sha = "a" * 40
        info = dict(
            head_sha=sha,
            event="push",
            head_branch="main",
            status="in_progress",
            path=".github/workflows/newsis.yml",
            head_repository={"full_name": "nirzaf/newsis.lk"},
        )
        jobs = [dict(name=n, conclusion="success") for n in release.REQUIRED]
        jobs.append(dict(name="production", status="in_progress"))
        self.assertTrue(release.eligible(sha, info, jobs))
        for field, bad in (
            ("event", "pull_request"),
            ("head_sha", "b" * 40),
            ("head_branch", "test"),
            ("status", "completed"),
            ("head_repository", {}),
            ("path", "other"),
        ):
            self.assertFalse(release.eligible(sha, {**info, field: bad}, jobs))
        self.assertFalse(release.eligible(sha, info, jobs[:-1]))
        self.assertFalse(release.eligible(sha, info, jobs[1:]))
        jobs[0]["conclusion"] = "failure"
        self.assertFalse(release.eligible(sha, info, jobs))

    def test_scope(self):
        self.assertEqual(
            release.components(["README.md", "deploy/ci/release.py"]), set()
        )
        self.assertEqual(
            release.components(["apps/storefront/src/a.tsx", "public/a.jpg"]), {"shop"}
        )
        self.assertEqual(
            release.components(["apps/backend/src/a.ts", "qts-sync/checkout.py"]),
            {"backend", "orders"},
        )
        self.assertEqual(
            release.components(["newsis_sidebar/newsis_sidebar/commerce.py"]),
            {"erp", "orders"},
        )
        self.assertEqual(
            release.components(["newsis-field-sales/src/App.tsx"]), {"field"}
        )
        self.assertEqual(
            release.components(["newsis-field-sales/apps/mobile/src/Billing.tsx"]),
            {"field"},
        )
        self.assertEqual(
            release.components(
                [
                    "newsis-field-sales/apps/mobile/android/app/build.gradle",
                    "newsis-field-sales/docs/OPERATIONS.md",
                ]
            ),
            set(),
        )
        for path in (
            "apps/backend/src/migrations/file.ts",
            "newsis_sidebar/newsis_sidebar/patches.txt",
            "newsis-field-sales/newsis_field_sales/doctype/item/item.json",
            "qts-sync/compose.yaml",
        ):
            with self.assertRaises(ValueError):
                release.components([path])

    def test_centre_needs_exact_operator_copy_and_database_confirmation(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(release, "ROOT", Path(tmp).resolve()), patch.object(release, "read") as read:
            src = release.ROOT / "src"
            files = list(release.CENTRE_SCHEMA)
            with self.assertRaises(ValueError):
                release.components(files, src)
            for root in (src, release.ROOT / "verified-schema"):
                for name in files:
                    (root / name).parent.mkdir(parents=True, exist_ok=True)
                    (root / name).write_text("reviewed")
            read.return_value = "f"
            with self.assertRaises(ValueError):
                release.components(files, src)
            self.assertIn("Migration20261228175339", read.call_args.args[-1])
            self.assertIn("public.centre_image_setting", read.call_args.args[-1])
            read.return_value = "t"
            self.assertEqual(release.components(files, src), {"backend"})
            with self.assertRaises(ValueError):
                release.components(files + ["apps/backend/src/modules/storefront/migrations/new.ts"], src)
            (src / files[0]).write_text("changed")
            with self.assertRaises(ValueError):
                release.components(files, src)

    def test_bottle_doctypes_need_exact_operator_copy_on_both_sites(self):
        repo = Path(__file__).resolve().parents[2]
        for name in release.BOTTLE_SCHEMA:
            self.assertTrue((repo / name).is_file(), name)
        with tempfile.TemporaryDirectory() as tmp, patch.object(release, "ROOT", Path(tmp).resolve()), patch.object(release, "read") as read:
            src = release.ROOT / "src"
            files = list(release.BOTTLE_SCHEMA)
            with self.assertRaises(ValueError):
                release.components(files)
            with self.assertRaises(ValueError):
                release.components(files, src)
            for root in (src, release.ROOT / "verified-schema"):
                for name in files:
                    (root / name).parent.mkdir(parents=True, exist_ok=True)
                    (root / name).write_text("reviewed")
            read.assert_not_called()
            for states in (["f"], ["t", "f"]):
                read.side_effect = states
                with self.assertRaises(ValueError):
                    release.components(files, src)
            self.assertEqual(read.call_args.args[-1], "sales-pilot.local")
            read.side_effect = None
            read.return_value = "t"
            self.assertEqual(release.components(files, src), {"erp", "orders"})
            self.assertEqual(release.components(files[:1], src), {"erp", "orders"})
            with self.assertRaises(ValueError):
                release.components(files + [f"{release.DOCTYPES}/bottle_new/bottle_new.json"], src)
            (src / files[0]).write_text("changed")
            with self.assertRaises(ValueError):
                release.components(files, src)

    def test_field_proxy_requires_manual_install(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(release, "ERP", Path(tmp)):
            src = Path(tmp) / "src"
            name = "newsis-field-sales/deploy/production.conf"
            candidate = src / name
            installed = Path(tmp) / "field-live/production.conf"
            for path in (candidate, installed):
                path.parent.mkdir(parents=True)
                path.write_text("same")
            self.assertEqual(release.components([name], src), set())
            candidate.write_text("different")
            with self.assertRaises(ValueError):
                release.components([name], src)
            installed.unlink()
            with self.assertRaises(ValueError):
                release.components([name], src)

    def test_expense_requires_exact_schema_receipts_real_sites_and_mounted_gateway(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp).resolve()
            with (
                patch.object(release, "ROOT", root),
                patch.object(release, "ERP", root / "erp"),
                patch.object(release, "DEMO", root / "training"),
                patch.object(release, "read") as read,
            ):
                src = root / "src"
                paths = release.EXPENSE_SCHEMA + release.EXPENSE_PROXY
                with self.assertRaises(ValueError):
                    release.components(paths)
                with self.assertRaises(ValueError):
                    release.components(paths, src)
                for name, path in zip(release.EXPENSE_NAMES, release.EXPENSE_SCHEMA):
                    for base in (src, root / "verified-schema"):
                        obj = base / path
                        obj.parent.mkdir(parents=True, exist_ok=True)
                        obj.write_text(json.dumps({"name": name, "doctype": "DocType", "fields": []}))
                policy = b" location ~ ^/api/method/(other" + release.EXPENSE_MARKER + b"outlet_identity)$ {"
                live_raw = release.ERP / "field-live/production.conf"
                live_observed = release.ERP / "field-live/observed.conf"
                training = release.DEMO / "sales.conf"
                observed = policy + b"\nlocation ^~ /assets/android/ {\nlocation = /_field-signal {\n"
                for path, data in (
                    (src / paths[-2], policy),
                    (src / paths[-1], policy),
                    (root / "verified-schema" / paths[-2], policy),
                    (root / "verified-schema" / paths[-1], policy),
                    (live_raw, policy), (live_observed, observed),
                    (root / "verified-schema" / release.EXPENSE_OBSERVED, observed),
                    (training, policy),
                ):
                    path.parent.mkdir(parents=True, exist_ok=True)
                    path.write_bytes(data)
                with self.assertRaises(ValueError):
                    release.components(paths, src)
                read.assert_not_called()

                evidence = {}
                for key in ("live_backup_restore", "training_backup_restore", "isolated_acceptance",
                            "gateway_acceptance", "physical_android"):
                    link = "operator-evidence/" + key
                    path = root / link
                    path.parent.mkdir(exist_ok=True)
                    path.write_text("test only")
                    evidence[key] = {"path": link, "sha256": release.digest(path)}
                receipt_path = root / "verified-schema/expense-adoption.json"
                receipt = dict(scope="field-expense-v1",
                               controller_sha256=release.digest(Path(release.__file__)),
                               files={name: release.digest(src / name) for name in paths},
                               observed_sha256=release.digest(live_observed),
                               evidence=evidence)
                receipt_path.write_text(json.dumps(receipt))

                def responses(live_result="t", training_result="t", bad_mount=False, stale_digest=False):
                    def response(*args):
                        if args[:2] == ("docker", "inspect"):
                            name = args[-1]
                            path = live_observed if name == "erpnext-field-web-1" else training
                            return json.dumps([{"Destination":"/etc/nginx/conf.d/default.conf",
                                                "Source": str(path), "Type": "bind", "RW": bad_mount}])
                        if args[3] == "sha256sum":
                            path = live_observed if args[2] == "erpnext-field-web-1" else training
                            return ("x" if stale_digest else release.digest(path)) + "  default.conf"
                        if args[3] == "nginx":
                            self.assertEqual(args[-1], "-t")
                            return ""
                        self.assertEqual(args[3:6], ("env/bin/python", "-c", release.EXPENSE_CHECK))
                        self.assertIn("NON_UNIQUE", args[5])
                        self.assertIn("Field Expense Settings", args[5])
                        if args[2] == "erpnext-backend-1":
                            self.assertEqual(args[6], release.SITE)
                            return live_result
                        self.assertEqual(args[2], "newsis-field-backend-1")
                        self.assertEqual(args[6], "sales-pilot.local")
                        return training_result
                    return response

                for options in ({"live_result":"f"}, {"training_result":"f"},
                                {"bad_mount":True}, {"stale_digest":True}):
                    read.side_effect = responses(**options)
                    with self.assertRaises(ValueError):
                        release.components(paths, src)
                read.side_effect = responses()
                self.assertEqual(release.components(paths, src), {"erp", "orders"})
                self.assertEqual(release.components(release.EXPENSE_PROXY, src), set())
                with self.assertRaises(ValueError):
                    release.components(paths + ("newsis-field-sales/deploy/unknown.conf",), src)
                with self.assertRaises(ValueError):
                    release.components(paths + (release.DOCTYPES + "/other/other.json",), src)
                live_observed.write_bytes(observed.replace(b"/assets/android/", b"/lost/"))
                with self.assertRaises(ValueError):
                    release.components(paths, src)
                live_observed.write_bytes(observed)
                (root / evidence["physical_android"]["path"]).unlink()
                with self.assertRaises(ValueError):
                    release.components(paths, src)
                # Exact candidate/protected copies or a matching live *raw*
                # policy alone are not authority to ship the feature.
                (root / evidence["physical_android"]["path"]).write_text("unreviewed replacement")
                with self.assertRaises(ValueError):
                    release.components(paths, src)
                (root / evidence["physical_android"]["path"]).write_text("test only")
                name = paths[0]
                protected = root / "verified-schema" / name
                protected.unlink()
                protected.symlink_to(src / name)
                with self.assertRaises(ValueError):
                    release.components(paths, src)
                with self.assertRaises(ValueError):
                    release.components([release.EXPENSE_PROXY[0]], src)

    def test_rollback(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            old = root / "orders.py"
            new = root / "compose.override.yaml"
            old.write_bytes(b"old")
            state = []

            def start(project, services):
                state.append((old.read_bytes(), new.exists()))

            def health():
                if new.exists():
                    raise RuntimeError("New version unhealthy")

            with (
                patch.object(release, "start", start),
                self.assertRaisesRegex(RuntimeError, "unhealthy"),
            ):
                release.activate(
                    {old: b"new", new: b"{}"},
                    [(root, ["orders"])],
                    root / "saved",
                    health,
                )
            self.assertEqual(state, [(b"new", True), (b"old", False)])

    def test_stale_head(self):
        with (
            patch.object(release, "read", return_value="b" * 40 + " refs/heads/main"),
            self.assertRaises(RuntimeError),
        ):
            release.current("a" * 40)

    def test_dry_run_is_mandatory(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "qts-sync").mkdir()
            (root / "newsis_sidebar/newsis_sidebar").mkdir(parents=True)
            for path in (
                "qts-sync/orders.py",
                "qts-sync/checkout.py",
                "newsis_sidebar/newsis_sidebar/commerce.py",
            ):
                (root / path).touch()
            with patch.object(release, "SYNC", root / "qts-sync"):
                files, projects = release.prepare(
                    root, "a" * 40, {"orders"}, {"erp": "preview"}, root
                )
            self.assertIn(
                b'"QTS_AUTO_POST": "0"', files[root / "qts-sync/compose.override.yaml"]
            )
            self.assertEqual(len(projects), 1)
