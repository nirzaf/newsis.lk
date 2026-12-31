import subprocess
import tempfile
import unittest
from pathlib import Path

import release_preflight as preflight


class Preflight(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        self.git("init", "-q")
        self.git("config", "user.email", "test@example.invalid")
        self.git("config", "user.name", "Test")
        self.base = self.add("README.md", "baseline")

    def git(self, *args):
        return preflight.git(self.root, *args).decode().strip()

    def add(self, path, content):
        file = self.root / path
        file.parent.mkdir(parents=True, exist_ok=True)
        file.write_text(content)
        self.git("add", "--", path)
        self.git("commit", "-qm", "fixture")
        return self.git("rev-parse", "HEAD")

    def test_docs_head_keeps_all_earlier_schema_blocks(self):
        paths = ["newsis-field-sales/example/doctype/a/a.json",
                 "newsis-field-sales/example/doctype/b/b.json"]
        for path in paths:
            self.add(path, "{}")
        self.add("apps/storefront/source.ts", "test")
        head = self.add("release.md", "docs-only tip")
        result = preflight.plan(self.root, self.base, head)
        self.assertEqual(result["changed_paths"], 4)
        self.assertEqual([entry["path"] for entry in result["operator_review"]], paths)
        self.assertEqual(result["other_components"], ["shop"])

    def test_ordinary_changes_and_same_commit(self):
        head = self.add("apps/backend/source.ts", "test")
        result = preflight.plan(self.root, self.base, head)
        self.assertEqual(result["operator_review"], [])
        self.assertEqual(result["other_components"], ["backend"])
        self.assertEqual(preflight.plan(self.root, head, head)["changed_paths"], 0)

    def test_offline_preflight_never_claims_host_managed_proxy_is_verified(self):
        head = self.add("newsis-field-sales/deploy/production.conf", "test")
        self.assertEqual(len(preflight.plan(self.root, self.base, head)["operator_review"]), 1)

    def test_invalid_blob_or_non_ancestor_inputs_do_not_pass(self):
        with self.assertRaises(ValueError):
            preflight.plan(self.root, "HEAD", self.base)
        blob = self.git("rev-parse", self.base + ":README.md")
        with self.assertRaises(ValueError):
            preflight.plan(self.root, self.base, blob)
        head = self.add("README.md", "next")
        with self.assertRaises(subprocess.CalledProcessError):
            preflight.plan(self.root, head, self.base)
