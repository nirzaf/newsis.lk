import unittest
from unittest.mock import patch

import performance
from affected import plan


def stamp(s):
    return f"2027-01-01T00:00:{s:02d}Z"


def job(name, start, end, state="success"):
    return dict(
        name=name, started_at=stamp(start), completed_at=stamp(end), conclusion=state
    )


class Report(unittest.TestCase):
    def test_elapsed_and_parallel_runner_time_differ(self):
        run = dict(created_at=stamp(0), status="in_progress", id=1, run_attempt=1)
        jobs = [
            job("policies", 2, 10),
            job("telemetry-tests", 3, 11),
            job("storefront", 12, 35),
            job("commerce", 2, 9, "skipped"),
        ]
        data = performance.measure(
            run, jobs, stamp(38), plan(["apps/storefront/src/banner.css"])
        )
        self.assertEqual(data["runner_s"], 39)
        self.assertEqual(data["wall_s"], 38)
        self.assertEqual(data["queue_s"], 2)
        self.assertEqual(data["estimated_avoided_s"], 664.5)
        self.assertEqual(
            data["critical_path"], ["policies", "storefront", "validation"]
        )
        self.assertNotIn("commerce", data["job_seconds"])
        self.assertEqual(
            performance.measure(run, jobs, stamp(38), None)["estimated_avoided_s"], 0
        )

    def test_nightly_signals_are_advisory(self):
        report = {}
        runs = [
            dict(
                id=i,
                created_at=stamp(1),
                updated_at=stamp(20),
                head_sha="test",
                event="pull_request",
                run_attempt=i,
                conclusion=c,
            )
            for i, c in [(2, "success"), (1, "failure")]
        ]
        with (
            patch("performance.git", return_value=b"README.md\0"),
            patch("performance.api", return_value=dict(workflow_runs=runs)),
        ):
            performance.nightly(report, [job("commerce", 2, 9, "failure")])
        self.assertEqual(report["possible_misses"], ["commerce"])
        self.assertEqual(report["repeat_attempts"], [2])
        self.assertEqual(report["outcome_changes"], [2])
