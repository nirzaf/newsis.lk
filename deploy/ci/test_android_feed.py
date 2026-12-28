import hashlib
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch
import android_feed as feed


class AndroidFeedTests(unittest.TestCase):
    def setUp(self):
        folder = TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        self.file = self.root / "latest.json"
        self.binary = b"synthetic-test-only"
        self.data = dict(package=feed.PACKAGE, versionCode=12, versionName="2.1", minimumVersionCode=11,
                         sha256=hashlib.sha256(self.binary).hexdigest(), size=len(self.binary))
        self.tag = dict(tag_name="sales-live-v12", draft=False, prerelease=False,
                        author={"login": "github-actions[bot]"})

    def run_mirror(self, content=None):
        responses = [json.dumps([self.tag]).encode(), json.dumps(self.data).encode(),
                     self.binary if content is None else content]
        with patch.object(feed, "fetch", side_effect=responses):
            feed.mirror(self.root)
        return json.loads(self.file.read_bytes())

    def test_publish_repeat_and_ignore_rollback(self):
        self.assertEqual(self.run_mirror(), self.data)
        self.assertEqual(self.run_mirror(), self.data)
        self.tag["tag_name"] = "sales-live-v10"
        self.assertEqual(self.run_mirror(), self.data)
        self.assertEqual((self.root / (self.data["sha256"] + ".apk")).read_bytes(), self.binary)

    def test_no_unsigned_placeholder_or_untrusted_release(self):
        self.tag["author"]["login"] = "external"
        self.assertEqual(self.run_mirror()["versionCode"], 0)
        self.assertFalse(list(self.root.glob("*.apk")))

    def test_corrupt_download_preserves_last_release(self):
        first = self.run_mirror()
        self.tag["tag_name"] = "sales-live-v13"
        self.data["versionCode"] = 13
        with self.assertRaises(ValueError):
            self.run_mirror(b"x" * len(self.binary))
        self.assertEqual(json.loads(self.file.read_bytes()), first)
        self.assertEqual(len(list(self.root.glob("*.apk"))), 1)

    def test_publication_date_backfill_and_repair(self):
        self.run_mirror()
        self.tag["published_at"] = "2026-12-28T20:00:00Z"
        expected = dict(self.data, publishedAt=self.tag["published_at"])
        with patch.object(feed, "fetch", return_value=json.dumps([self.tag]).encode()) as fetch:
            feed.mirror(self.root)
            fetch.assert_called_once()
        self.assertEqual(json.loads(self.file.read_bytes()), expected)
        (self.root / (self.data["sha256"] + ".apk")).unlink()
        self.assertEqual(self.run_mirror(), expected)

    def test_invalid_inputs(self):
        for k, v in (("package", "lk.newsis.sales"), ("versionCode", -1), ("versionName", "../"),
                     ("minimumVersionCode", 13), ("size", feed.LIMIT+1), ("sha256", "x"*64)):
            with self.assertRaises(ValueError):
                feed.validate(dict(self.data, **{k: v}))
