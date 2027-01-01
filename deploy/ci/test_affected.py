import json
import os
import tempfile
import unittest
from unittest.mock import patch

import affected
import validation


class Planner(unittest.TestCase):
    def test_graph(self):
        all_jobs = set(affected.JOBS)
        field = {"android", "browser"}
        shop = {"storefront"}
        commerce = {"storefront", "commerce"}
        for file, expected in [
            ("apps/storefront/src/components/Card.tsx", shop),
            ("apps/storefront/pnpm-lock.yaml", shop),
            ("apps/backend/src/api/catalog/route.ts", commerce),
            ("apps/backend/src/admin/routes/centre/page.tsx", {"commerce"}),
            ("apps/backend/pnpm-lock.yaml", commerce),
            ("apps/mail/relay.py", commerce),
            ("newsis_sidebar/newsis_sidebar/public/css/sidebar.css", set()),
            ("newsis_sidebar/newsis_sidebar/catalogue.py", all_jobs),
            ("scripts/locations/build.py", field | shop),
            ("newsis-field-sales/apps/mobile/android/app/build.gradle", field),
            ("newsis-field-sales/apps/mobile/android/app/src/main/Printer.kt", field),
            ("newsis-field-sales/apps/mobile/capacitor.config.ts", field),
            ("newsis-field-sales/apps/mobile/src/bridge.ts", field),
            ("newsis-field-sales/packages/ui/button.tsx", field),
            ("newsis-field-sales/bun.lock", field),
            ("newsis-field-sales/tests/mobile.spec.ts", {"browser"}),
            ("newsis-field-sales/docs/requirements/CLIENT_DECISIONS.md", {"browser"}),
            ("docs/release-notes/coverage.md", set()),
            ("deploy/ci/PERFORMANCE.md", set()),
            ("docs/runner.sh", all_jobs),
            ("pnpm-lock.yaml", all_jobs),
            ("package.json", all_jobs),
            ("apps/backend/src/modules/foo/migrations/add.ts", all_jobs),
            ("apps/backend/src/api/auth/login.ts", all_jobs),
            ("apps/storefront/src/pages/payment.ts", all_jobs),
            ("newsis-field-sales/packages/contracts.ts", all_jobs),
            ("newsis-field-sales/packages/engine.ts", all_jobs),
            ("qts-sync/worker.ts", all_jobs),
            ("newsis_sidebar/newsis_sidebar/stock_approval.py", all_jobs),
            ("deploy/ci/check.sh", all_jobs),
            (".github/workflows/newsis.yml", all_jobs),
            ("new-project/thing.md", all_jobs),
        ]:
            with self.subTest(file=file):
                p = affected.plan([file])
                self.assertEqual({k for k, v in p["jobs"].items() if v}, expected)
        self.assertTrue(
            all(
                affected.outputs(
                    affected.plan(["apps/backend/a", "newsis-field-sales/src/a"])
                ).values()
            )
        )

    def test_git_boundaries(self):
        with (
            tempfile.TemporaryDirectory() as folder,
            patch.dict(os.environ, GIT_CONFIG_NOSYSTEM="1"),
        ):
            self.addCleanup(os.chdir, os.getcwd())
            os.chdir(folder)

            def git(*args):
                return affected.git(*args).decode().strip()

            def commit():
                git("add", ".")
                git(
                    "-c",
                    "user.name=CI",
                    "-c",
                    "user.email=test@example.invalid",
                    "-c",
                    "commit.gpgsign=false",
                    "commit",
                    "-qm",
                    "fixture",
                )
                return git("rev-parse", "HEAD")

            from pathlib import Path

            git("init", "-qb", "main")
            original = Path("apps/storefront/old\nname")
            original.parent.mkdir(parents=True)
            original.write_text("a")
            deleted = Path("apps/storefront/remove")
            deleted.write_text("b")
            base = commit()
            git("checkout", "-qb", "topic")
            deleted.unlink()
            commit()
            new = Path("newsis-field-sales/src/next")
            new.parent.mkdir(parents=True)
            original.rename(new)
            head = commit()
            git("checkout", "-q", "main")
            Path("README.md").write_text("base advanced")
            main = commit()
            git(
                "-c",
                "user.name=CI",
                "-c",
                "user.email=test@example.invalid",
                "-c",
                "commit.gpgsign=false",
                "merge",
                "-q",
                "--no-edit",
                "topic",
            )
            merge = git("rev-parse", "HEAD")
            files = {str(original), str(deleted), str(new)}
            self.assertEqual(affected.changes(base, head), files)
            self.assertEqual(
                affected.changes(main, head, pr=True, checkout=merge), files
            )
            self.assertEqual(affected.changes(main, merge), files)
            with self.assertRaises(ValueError):
                affected.changes(main, head)
            event = {"pull_request": {"head": {"sha": head}, "base": {"sha": main}}}
            self.assertIsNone(
                affected.select("pull_request", event, merge, "ref")["full"]
            )
            self.assertTrue(affected.select("pull_request", event, head, "ref")["full"])
            self.assertTrue(
                affected.select(
                    "push", dict(before=base, after=head, forced=True), head, "ref"
                )["full"]
            )
            for missing in (None, "0" * 40, "f" * 40, "--help"):
                self.assertTrue(
                    affected.select(
                        "push", dict(before=missing, after=head), head, "ref"
                    )["full"]
                )

    def test_release_and_manual(self):
        for event in ("push", "workflow_dispatch", "schedule", "merge_group"):
            self.assertTrue(affected.select(event, {}, "", "refs/heads/main")["full"])
        self.assertTrue(affected.select("pull_request", {}, "", "ref", True)["full"])
        self.assertTrue(affected.plan([])["full"])

    def test_gate(self):
        sha = "a" * 40
        needs = {
            k: dict(result="success", outputs={})
            for k in ("policies", "telemetry-tests", "field", "commerce", "storefront")
        }
        needs["policies"]["outputs"]["plan"] = json.dumps(
            affected.plan(force="full regression")
        )
        needs["field"]["outputs"] = dict(android=sha, browser=sha, artifact="44")
        for k in ("commerce", "storefront"):
            needs[k]["outputs"][k] = sha
        validation.check(needs, sha, True)
        for name in needs:
            for state in ("skipped", "failure", "cancelled", ""):
                with (
                    patch.dict(needs[name], result=state),
                    self.assertRaises(ValueError),
                ):
                    validation.check(needs, sha, True)
        for key in ("artifact", "browser", "android"):
            with (
                patch.dict(needs["field"]["outputs"], {key: "wrong"}),
                self.assertRaises(ValueError),
            ):
                validation.check(needs, sha, True)
        needs["policies"]["outputs"]["plan"] = json.dumps(affected.plan(["README.md"]))
        for name in ("storefront", "commerce", "field"):
            needs[name] = dict(result="skipped", outputs={})
        validation.check(needs, sha, False)
        with self.assertRaises(ValueError):
            validation.check(needs, sha, True)

    def test_concurrent_push(self):
        pr = dict(head=dict(sha="h"), base=dict(sha="b"), state="open")
        validation.current(pr, pr)
        for key in ("base", "head"):
            with self.assertRaises(ValueError):
                validation.current(pr, {**pr, key: dict(sha="changed")})

    def test_codex_push_cannot_hide_a_missing_or_different_pr_run(self):
        repo, branch = "test/project", "codex/work"
        base, head = "1" * 40, "2" * 40
        pr = dict(
            number=2,
            base=dict(sha=base, ref="main"),
            head=dict(repo=dict(full_name=repo), ref=branch, sha=head),
        )
        run = dict(
            id=4,
            head_sha=head,
            head_branch=branch,
            event="pull_request",
            head_repository=pr["head"]["repo"],
            pull_requests=[pr],
            status="in_progress",
        )
        path = "apps/storefront/src/style.css"
        args = ("push", dict(before=base, after=head), head, "refs/heads/" + branch)
        with (
            patch.dict(os.environ, GITHUB_REPOSITORY=repo),
            patch("affected.changes", return_value={path}) as diff,
            patch("affected.query") as api,
        ):
            api.side_effect = [[pr], dict(workflow_runs=[run])]
            p = affected.select(*args)
            self.assertEqual(p["delegated"], 4)
            self.assertFalse(any(affected.outputs(p).values()))
            for change in [
                dict(head_sha=base),
                dict(pull_requests=[]),
                dict(status="completed", conclusion="cancelled"),
                dict(event="push"),
            ]:
                api.side_effect = [[pr], dict(workflow_runs=[{**run, **change}])]
                self.assertTrue(affected.outputs(affected.select(*args))["storefront"])
            api.side_effect = [[pr]]
            diff.side_effect = [{path}, set()]
            self.assertTrue(affected.outputs(affected.select(*args))["storefront"])
            diff.side_effect = None
            api.side_effect = OSError()
            self.assertTrue(affected.outputs(affected.select(*args))["storefront"])
            self.assertTrue(
                all(affected.outputs(affected.select(*args, force=True)).values())
            )

    def test_dispatch_and_schedule(self):
        for event in ["schedule", "merge_group"]:
            self.assertTrue(
                all(
                    affected.outputs(
                        affected.select(event, {}, "hash", "refs/heads/test")
                    ).values()
                )
            )
        dispatch = dict(inputs=dict(base_sha="1" * 40))
        with patch("affected.changes", return_value={"README.md"}):
            self.assertFalse(
                any(
                    affected.outputs(
                        affected.select("workflow_dispatch", dispatch, "2" * 40, "ref")
                    ).values()
                )
            )
            self.assertTrue(
                all(
                    affected.outputs(
                        affected.select(
                            "workflow_dispatch", dispatch, "2" * 40, "refs/heads/main"
                        )
                    ).values()
                )
            )

    def test_artifact_binding(self):
        field = dict(artifact="12", digest="b" * 64)
        metadata = dict(
            name="newsis-field-web",
            id=12,
            workflow_run=dict(id=128),
            expired=False,
            size_in_bytes=120,
            digest="sha256:" + field["digest"],
        )
        validation.artifact(field, metadata, "128")
        for key, value in [
            ("expired", True),
            ("size_in_bytes", 0),
            ("name", "newsis-field-training"),
            ("workflow_run", dict(id=15)),
            ("id", 21),
            ("digest", "sha256:" + "d" * 64),
        ]:
            with self.subTest(key=key), self.assertRaises(ValueError):
                validation.artifact(field, {**metadata, key: value}, 128)
        with self.assertRaises(KeyError):
            validation.artifact(field, {}, 128)
        with self.assertRaises(ValueError):
            validation.artifact(dict(artifact="12", digest="garbage"), metadata, 128)

    def test_sensitive_inputs_and_invalid_plan(self):
        for path in (
            "newsis-field-sales/packages/sale-rules.ts",
            "newsis-field-sales/packages/browser-store.ts",
            "apps/storefront/src/lib/centre/types.ts",
            "apps/backend/src/api/middlewares.ts",
            "newsis-field-sales/apps/mobile/android/app/src/main/SalesApi.kt",
            "newsis-field-sales/newsis_field_sales/newsis_field_sales/operations.py",
            "scripts/verify-unknown.py",
        ):
            with self.subTest(path=path):
                self.assertTrue(all(affected.outputs(affected.plan([path])).values()))
        corrupted = affected.plan(["apps/storefront/src/banner.tsx"])
        corrupted["jobs"]["storefront"] = []
        with self.assertRaises(ValueError):
            validation.check(
                {"policies": {"outputs": {"plan": json.dumps(corrupted)}}},
                "head",
                False,
            )
