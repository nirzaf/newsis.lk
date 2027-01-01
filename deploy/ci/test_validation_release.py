"""Exercise delivery boundaries without a registry, production host or credentials."""

import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import release


class Baseline(unittest.TestCase):
    def test_unsuccessful_pushes_do_not_become_the_release_baseline(self):
        previous, candidate = "a" * 40, "e" * 40
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            marker = root / "last"
            marker.write_text(previous)
            # The VPS observes these states before recording a successful delivery.
            # A failed or cancelled push can contain changes absent from the next PR.
            for state in ("failure", "cancelled"):
                jobs = [dict(name=n, conclusion="success") for n in release.REQUIRED]
                jobs.append(dict(name="production", conclusion=state))
                info = dict(
                    head_sha=candidate,
                    event="push",
                    head_branch="main",
                    status="completed",
                    path=".github/workflows/newsis.yml",
                    head_repository=dict(full_name="nirzaf/newsis.lk"),
                )
                self.assertFalse(release.eligible(candidate, info, jobs))
            changes = [
                "apps/storefront/src/banner.tsx",
                "qts-sync/worker.ts",
                "apps/backend/src/media.ts",
            ]

            def read(*args, **kwargs):
                if args == ("git", "rev-parse", "HEAD"):
                    return candidate
                self.assertEqual(
                    args,
                    (
                        "git",
                        "diff",
                        "--no-renames",
                        "--name-only",
                        "-z",
                        previous,
                        candidate,
                    ),
                )
                return "\0".join(changes) + "\0"

            with (
                patch.object(release, "ROOT", root),
                patch.object(release, "current"),
                patch.object(release, "read", side_effect=read),
                patch.object(release, "run") as command,
                patch.object(
                    release, "components", side_effect=RuntimeError("end of planning")
                ) as selected,
                self.assertRaisesRegex(RuntimeError, "end of planning"),
            ):
                release.release(candidate, 1, 1)
            self.assertEqual(
                command.call_args.args,
                ("git", "merge-base", "--is-ancestor", previous, candidate),
            )
            self.assertEqual(set(selected.call_args.args[0]), {"", *changes})
            self.assertEqual(release.components(changes), {"shop", "bridge", "backend"})
            self.assertEqual(marker.read_text(), previous)

    def test_invalid_or_absent_release_marker_blocks_work(self):
        with (
            tempfile.TemporaryDirectory() as folder,
            patch.object(release, "ROOT", Path(folder)),
            patch.object(release, "current"),
            patch.object(release, "run") as command,
        ):
            with self.assertRaises(FileNotFoundError):
                release.release("a" * 40, 1, 1)
            (Path(folder) / "last").write_text("incomplete")
            with self.assertRaisesRegex(ValueError, "verified baseline"):
                release.release("a" * 40, 1, 1)
            command.assert_not_called()

    def test_workflow_boundaries(self):
        workflows = Path(__file__).resolve().parents[2] / ".github" / "workflows"
        parent = (workflows / "newsis.yml").read_text()
        child = (workflows / "newsis-field-sales.yml").read_text()
        self.assertIn(
            "cancel-in-progress: ${{ github.event_name == 'pull_request' }}", parent
        )
        self.assertIn("validation:\n    if: always()", parent)
        self.assertIn(
            "needs: [policies, telemetry-tests, storefront, commerce, field]", parent
        )
        for job in (
            "sign-live",
            "production",
            "archive-source",
            "publish-live-update",
            "observability",
        ):
            section = parent.split(f"\n  {job}:\n", 1)[1].split("    steps:", 1)[0]
            self.assertIn("github.event_name == 'push'", section)
            self.assertIn("github.ref == 'refs/heads/main'", section)
            if job in ("sign-live", "production"):
                self.assertIn("validation]", section)
        self.assertIn("needs: [verify, browser]", child)
        self.assertIn(
            "github.event_name == 'workflow_dispatch' && inputs.sign_live", child
        )
        self.assertIn("--no-build-cache", child)
