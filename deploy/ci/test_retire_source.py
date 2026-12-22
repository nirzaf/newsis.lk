import json
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import retire_source as retention


class SourceRetention(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name).resolve()
        checkout = self.root / "checkout"

        def git(*args):
            return subprocess.check_output(["git", "-C", checkout, *args], text=True).strip()

        checkout.mkdir()
        git("init", "-q")
        git("remote", "add", "origin", retention.REPO + ".git")
        (checkout / "app").write_text("public\n")
        (checkout / ".gitignore").write_text(".env\n")
        git("add", "app", ".gitignore")
        git("-c", "user.name=Test", "-c", "user.email=test@example.invalid", "commit", "-qm", "fixture")
        self.sha = git("rev-parse", "HEAD")
        self.current = "b" * 40
        (self.root / "last").write_text(self.current)
        self.work = self.root / (self.sha + "-abcdef12")
        self.work.mkdir()
        (self.work / "receipt.json").write_text(json.dumps({"commit": self.sha}))
        (self.work / "backup").mkdir()
        self.dump = self.work / "backup" / "db.dump"
        self.dump.write_bytes(b"private")
        self.src = self.work / "src"
        checkout.rename(self.src)
        self.enterContext(patch.object(retention, "ROOT", self.root))
        self.real_in_use = retention.in_use
        self.mounted = self.enterContext(patch.object(retention, "in_use", return_value=False))
        self.verified = self.enterContext(patch.object(retention, "verified", return_value=True))

    def test_apply_only_removes_verified_source(self):
        proof = self.src / "public/assets/newsis-release-100-1.txt"
        proof.parent.mkdir(parents=True)
        proof.write_text(self.sha + "\n")
        self.assertTrue(retention.retire(self.work, self.current))
        self.assertTrue(self.src.exists())
        self.assertTrue(retention.retire(self.work, self.current, True))
        self.assertFalse(self.src.exists())
        self.assertEqual(self.dump.read_bytes(), b"private")
        self.assertEqual((self.work / proof.name).read_text().strip(), self.sha)
        self.assertTrue((self.work / "receipt.json").is_file())

    def test_preserve_active_mounted_unverified_and_dirty_sources(self):
        self.assertFalse(retention.retire(self.work, self.sha, True))
        self.mounted.return_value = True
        self.assertFalse(retention.retire(self.work, self.current, True))
        self.mounted.return_value = False
        self.verified.return_value = False
        self.assertFalse(retention.retire(self.work, self.current, True))
        self.verified.return_value = True
        for name in (".env", "untracked"):
            path = self.src / name
            path.write_text("private")
            self.assertFalse(retention.retire(self.work, self.current, True))
            path.unlink()
        (self.src / "app").write_text("modified")
        self.assertFalse(retention.retire(self.work, self.current, True))
        self.assertTrue(self.src.is_dir())

    def test_changed_baseline(self):
        (self.root / "last").write_text(self.sha)
        self.assertFalse(retention.retire(self.work, self.current, True))

    def test_mount_inside_public_assets(self):
        mounts = json.dumps([{"Type": "bind", "Source": str(self.src / "public")}])
        with patch.object(retention, "output", side_effect=["container", mounts]):
            self.assertTrue(self.real_in_use(self.src))

    def test_wrong_commit_or_symlink(self):
        (self.work / "receipt.json").write_text(json.dumps({"commit": self.current}))
        self.assertFalse(retention.retire(self.work, self.current, True))
        (self.work / "receipt.json").write_text(json.dumps({"commit": self.sha}))
        outside = self.root / "other"
        self.src.rename(outside)
        self.src.symlink_to(outside, target_is_directory=True)
        self.assertFalse(retention.retire(self.work, self.current, True))
        self.assertTrue((outside / "app").is_file())
