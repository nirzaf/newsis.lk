import hashlib
import io
import zipfile
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import release


class Delivery(unittest.TestCase):
    def test_locked_command(self):
        commit = "a" * 40
        cmd = "release " + commit + (" sha256:" + "b" * 64) * 3
        self.assertEqual(release.parse(cmd)[0], commit)
        for bad in ("", "bash", cmd + ";", cmd.replace(commit, "HEAD"), cmd[:-1]):
            with self.assertRaises(ValueError):
                release.parse(bad)

    def test_bundle(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            for bad in (False, True):
                data = io.BytesIO()
                with zipfile.ZipFile(data, "w") as z:
                    z.writestr("live/index.html", "live")
                    z.writestr("training/index.html", "training")
                    if bad:
                        z.writestr("live/../../invalid", "blocked")
                digest = "sha256:" + hashlib.sha256(data.getvalue()).hexdigest()
                data.seek(0)
                if bad:
                    with self.assertRaises(ValueError):
                        release.field_bundle(data, digest, root)
                else:
                    release.field_bundle(data, digest, root)
                    self.assertEqual((root / "live/index.html").read_text(), "live")
                    data.seek(0)
                    with self.assertRaises(ValueError):
                        release.field_bundle(data, digest + "f", root)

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
        for path in (
            "apps/backend/src/migrations/file.ts",
            "newsis_sidebar/newsis_sidebar/patches.txt",
            "newsis-field-sales/newsis_field_sales/doctype/item/item.json",
            "qts-sync/compose.yaml",
        ):
            with self.assertRaises(ValueError):
                release.components([path])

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
