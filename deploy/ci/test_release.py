import json
import tempfile
import time
import unittest
from pathlib import Path
from unittest.mock import patch
from zipfile import ZipFile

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

    def test_expense_requires_exact_candidate_physical_receipts_real_sites_and_gateway(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp).resolve()
            with (
                patch.object(release, "ROOT", root),
                patch.object(release, "ERP", root / "erp"),
                patch.object(release, "DEMO", root / "training"),
                patch.object(release, "read") as read,
                patch.object(release, "run") as run,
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
                        obj.write_text(json.dumps({"name": name, "doctype": "DocType", "fields":
                            [{"fieldname":"enabled","fieldtype":"Check","default":"0"},
                             {"fieldname":"pause_new_entries","fieldtype":"Check","default":"0"}]
                            if name == "Field Expense Settings" else []}))
                base_policy = b" location ~ ^/api/method/(other|sales_exposure|outlet_identity)$ {"
                policy = base_policy.replace(b"|sales_exposure|outlet_identity", b"|sales_exposure" + release.EXPENSE_MARKER + b"outlet_identity")
                live_raw = release.ERP / "field-live/production.conf"
                live_observed = release.ERP / "field-live/observed.conf"
                training = release.DEMO / "sales.conf"
                suffix = b"\nlocation ^~ /assets/android/ {\nlocation = /_field-signal {\n"
                observed = policy + suffix
                for path, data in (
                    (src / paths[-2], policy), (src / paths[-1], policy),
                    (root / "verified-schema" / paths[-2], policy), (root / "verified-schema" / paths[-1], policy),
                    (live_raw, policy), (live_observed, observed), (training, policy),
                ):
                    path.parent.mkdir(parents=True, exist_ok=True)
                    path.write_bytes(data)
                with self.assertRaises(ValueError):
                    release.components(paths, src)
                read.assert_not_called()

                (src / release.EXPENSE_BUILD).parent.mkdir(parents=True, exist_ok=True)
                (src / release.EXPENSE_BUILD).write_text('versionCode = live ? 29 : 15\nversionName = live ? "2.10.0" : "2.4"\n')
                candidate = dict(commit="a"*40, tree="b"*40, **release.expense_versions(src))
                feed = dict(package=release.EXPENSE_LIVE_ID, versionCode=28, versionName="2.9.0", sha256="c"*64, size=123, minimumVersionCode=0)
                private = root / release.EXPENSE_OPERATOR
                private.parent.mkdir(mode=0o700)
                private.mkdir(mode=0o700)
                def evidence_file(name, content):
                    path = private / name
                    path.write_bytes(content)
                    path.chmod(0o600)
                    return dict(path=str(path.relative_to(root)), sha256=release.digest(path))
                def record(name, data):
                    return evidence_file(name, json.dumps(data).encode())

                apk = private / "training.apk"
                with ZipFile(apk, "w") as z:
                    z.writestr("AndroidManifest.xml", "synthetic manifest")
                    z.writestr("assets/capacitor.config.json", json.dumps({"appId":release.EXPENSE_TRAINING_ID}))
                    z.writestr("assets/public/index.html", "synthetic training")
                apk.chmod(0o600)
                binary = dict(path=str(apk.relative_to(root)), sha256=release.digest(apk))
                tested = dict(candidate["training"], sha256=release.digest(apk), size=apk.stat().st_size, signer_sha256="d"*64)
                provenance = dict(schema="newsis-training-apk-v1", candidate_commit=candidate["commit"],
                                  candidate_tree=candidate["tree"], checkout_commit="e"*40,
                                  run_id=1234, run_attempt=1, apk=tested)
                now = int(time.time())
                common = dict(candidate_commit=candidate["commit"],candidate_tree=candidate["tree"])
                proof = evidence_file("proof.log",b"synthetic test evidence only")
                maintenance = dict(not_before=now-120,not_after=now+300,adopted_at=now-10,
                                   approval=evidence_file("approval",b"synthetic test approval only"))
                physical = dict(scope="expense-physical-training-v1", **common,
                                checks={k:True for k in release.EXPENSE_DEVICE_CHECKS},
                                device_scope="dedicated-synthetic-training", completed_at=now-100,
                                apk=binary, proof=proof,
                                provenance=record("training-provenance.json", provenance), installed_apk=tested)
                evidence = {}
                check = dict(database=True,public_files=True,private_files=True,
                             isolated_restore=True,rollback_points_preserved=True)
                for key,site in (("live_backup_restore",release.SITE),("training_backup_restore","sales-pilot.local")):
                    evidence[key] = record(key,dict(scope="expense-backup-restore-v1",**common,site=site,
                                                    backup_completed_at=now-90,restore_completed_at=now-30,
                                                    checks=check,backup_sha256={k:"f"*64 for k in ("database","public_files","private_files")},proof=proof))
                for key,scope in (("isolated_acceptance","expense-isolated-acceptance-v1"),("gateway_acceptance","expense-gateway-acceptance-v1")):
                    evidence[key] = record(key,dict(scope=scope,**common,completed_at=now-100,passed=True,proof=proof))
                evidence["physical_android"] = record("physical.json", physical)
                receipt_path = private / "adoption.json"
                receipt = dict(scope="field-expense-v2",
                               controller_sha256=release.digest(Path(release.__file__)),
                               files={name: release.digest(src / name) for name in paths},
                               candidate=candidate, prior_live_feed=feed, maintenance=maintenance,
                               prior_policy=dict(live=evidence_file("prior-live", base_policy),
                                                 training=evidence_file("prior-training", base_policy),
                                                 observed=evidence_file("prior-observed", base_policy + suffix)),
                               observed_policy=evidence_file("observed", observed),
                               evidence=evidence)
                def save():
                    receipt_path.write_text(json.dumps(receipt))
                    receipt_path.chmod(0o600)
                save()
                def responses(live_result="t", training_result="t", bad_mount=False, stale_digest=False, wrong_tree=False, dirty=False, wrong_feed=False):
                    def response(*args, **kwargs):
                        if args[0] == "git":
                            if args[1] == "rev-parse":
                                self.assertEqual(kwargs.get("cwd"),src)
                                return "f"*40 if wrong_tree else candidate["tree"]
                            self.assertEqual(args[1],"status")
                            return " M code.py" if dirty else ""
                        if args[0] == "curl":
                            return json.dumps(dict(feed, versionCode=29) if wrong_feed else feed)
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
                        self.assertIn("permlevel", args[5])
                        self.assertIn("SELECT field,value FROM tabSingles", args[5])
                        self.assertIn("pause_new_entries", args[5])
                        self.assertNotIn('frappe.get_single("Field Expense Settings")', args[5])
                        if args[2] == "erpnext-backend-1":
                            self.assertEqual(args[6], release.SITE)
                            return live_result
                        self.assertEqual(args[2], "newsis-field-backend-1")
                        self.assertEqual(args[6], "sales-pilot.local")
                        return training_result
                    return response

                for options in ({"live_result":"f"}, {"training_result":"f"},
                                {"bad_mount":True}, {"stale_digest":True},
                                {"wrong_tree":True}, {"dirty":True}, {"wrong_feed":True}):
                    read.side_effect = responses(**options)
                    with self.assertRaises(ValueError):
                        release.components(paths, src)
                read.side_effect = responses()
                self.assertEqual(release.components(paths, src), {"erp", "orders"})
                run.assert_called_with("git", "merge-base", "--is-ancestor", candidate["commit"], "HEAD", cwd=src)
                self.assertEqual(release.components(release.EXPENSE_PROXY, src), set())
                with self.assertRaises(ValueError):
                    release.components(paths + ("newsis-field-sales/deploy/unknown.conf",), src)
                with self.assertRaises(ValueError):
                    release.components(paths + (release.DOCTYPES + "/other/other.json",), src)
                # Even an exact currently mounted/receipted config is
                # insufficient if it differs from the protected prior overlay.
                bad_observed = observed.replace(b"/assets/android/", b"/lost/") + b" location /extra {"
                live_observed.write_bytes(bad_observed)
                receipt["observed_policy"] = evidence_file("observed", bad_observed);save()
                with self.assertRaises(ValueError):
                    release.components(paths, src)
                live_observed.write_bytes(observed)
                receipt["observed_policy"] = evidence_file("observed", observed);save()
                # An expired/incorrect maintenance record or a stale backup
                # cannot be converted to approval by hashing its old evidence.
                receipt["maintenance"] = dict(maintenance,not_after=now-1);save()
                with self.assertRaises(ValueError):
                    release.components(paths, src)
                receipt["maintenance"] = maintenance;save()
                backup_path=root / evidence["live_backup_restore"]["path"]
                original_backup=json.loads(backup_path.read_text())
                evidence["live_backup_restore"]=record("live_backup_restore",dict(original_backup,backup_completed_at=now-500));save()
                with self.assertRaises(ValueError):
                    release.components(paths, src)
                evidence["live_backup_restore"]=record("live_backup_restore",original_backup);save()
                # Receipt and every private evidence file and its ancestors
                # must be owner-only, never just non-world-writable.
                for path, mode in ((receipt_path, 0o644),(private,0o755),(private / "physical.json",0o644),
                                   (root / "verified-schema",0o777)):
                    original = path.stat().st_mode & 0o777
                    path.chmod(mode)
                    with self.assertRaises(ValueError):
                        release.components(paths, src)
                    path.chmod(original)
                for field,value in (("candidate_tree","f"*40),("installed_apk",dict(tested,sha256="f"*64)),
                                    ("checks",{})):
                    receipt["evidence"]["physical_android"] = record("physical.json",dict(physical,**{field:value}));save()
                    with self.assertRaises(ValueError):
                        release.components(paths, src)
                receipt["evidence"]["physical_android"] = record("physical.json",physical);save()
                # Changed actual APK bytes fail even if evidence record has
                # not moved, and changed protected files cannot be symlinks.
                original_apk = apk.read_bytes()
                apk.write_bytes(b"changed")
                with self.assertRaises(ValueError):
                    release.components(paths, src)
                apk.write_bytes(original_apk)
                self.assertEqual(release.components(paths, src), {"erp", "orders"})
                # The distinct deferral route is explicit, candidate-bound,
                # expires, and records all device checks as still pending.
                # Every original backup/schema/gateway check remains required.
                live = dict(schema="newsis-live-unsigned-apk-v1", **common,
                            checkout_commit=provenance["checkout_commit"], run_id=1234, run_attempt=1,
                            apk=dict(candidate["live"], sha256="e"*64, size=1024, signed=False, debug=False))
                live_ref = record("live-provenance.json", live)
                owner_ref = evidence_file("owner", b"TEST ONLY owner-approved deferral")
                review_ref = evidence_file("review", b"TEST ONLY independent candidate review")
                deadline = dict(deadline_seconds=release.EXPENSE_DEVICE_DEADLINE_SECONDS,
                                deadline_start=release.EXPENSE_DEVICE_DEADLINE_START)
                pending_plan = dict(scope="expense-post-release-device-plan-v1", **common,
                                    live=candidate["live"], **deadline,
                                    checks={k:"pending" for k in release.EXPENSE_DEVICE_CHECKS},
                                    disable_and_recover=proof)
                plan_ref = record("device-plan.json", pending_plan)
                def fixture_archive(name, artifact_id, files):
                    target = private / (name + ".zip")
                    with ZipFile(target, "w") as z:
                        for filename, source in files.items():
                            z.write(source, filename)
                    target.chmod(0o600)
                    ref = dict(path=str(target.relative_to(root)), sha256=release.digest(target))
                    descriptor = dict(name=name, id=artifact_id, digest="sha256:"+ref["sha256"],
                                      size_in_bytes=target.stat().st_size, expired=False)
                    return dict(id=artifact_id, archive=ref), descriptor
                training_zip, training_descriptor = fixture_archive("newsis-field-training", 1, {
                    "apps/mobile/app-debug.apk": apk,
                    "training-apk-provenance.json": root / physical["provenance"]["path"],
                })
                live_zip, live_descriptor = fixture_archive("newsis-live-build-provenance", 2, {
                    "live-apk-provenance.json": root / live_ref["path"],
                })
                deferred = dict(scope="expense-deferred-physical-v1", **common,
                                decision=release.EXPENSE_DEFERRED_DECISION, physical_status="pending-post-release",
                                approved_at=now-110, **deadline, owner_approval=owner_ref,
                                independent_review=review_ref, post_release_plan=plan_ref, training_apk=binary,
                                training_provenance=physical["provenance"], live_provenance=live_ref,
                                ci_artifacts={"newsis-field-training":training_zip, "newsis-live-build-provenance":live_zip})
                ci = dict(id=1234,run_attempt=1,head_sha=candidate["commit"],event="pull_request",
                          path=".github/workflows/newsis.yml",status="completed",conclusion="success",
                          repository={"full_name":"nirzaf/newsis.lk"},head_repository={"full_name":"nirzaf/newsis.lk"})
                jobs = [dict(name=n,conclusion="success") for n in release.REQUIRED]
                def ci_result(path):
                    if path.endswith("/jobs"):
                        return {"jobs":jobs}
                    if path.endswith("/artifacts"):
                        return {"artifacts":[training_descriptor,live_descriptor]}
                    return ci
                physical_ref = evidence.pop("physical_android")
                evidence["deferred_android"] = record("deferred.json",deferred)
                save()
                with patch.object(release, "github", side_effect=ci_result):
                    # Strict scope can never substitute the deferred receipt.
                    self.assertFalse(release.expense_adopted(src))
                    receipt["scope"] = release.EXPENSE_DEFERRED_SCOPE; save()
                    self.assertTrue(release.expense_adopted(src))
                    summary = release.expense_acceptance_summary()
                    self.assertEqual(summary["physical_status"], "pending-post-release")
                    self.assertEqual(summary["deadline_seconds"],7*86400)
                    self.assertEqual(summary["deadline_status"],"pending-verified-availability")
                    self.assertNotIn("due_at",summary)
                    for override in (
                        {"physical_status":"verified"}, {"decision":"approve"},
                        {"owner_approval":None}, {"independent_review":None},
                        {"candidate_tree":"f"*40}, {"approved_at":now+1},
                        {"deadline_seconds":0}, {"deadline_seconds":8*86400}, {"deadline_start":"CI"}, {"due_at":now+86400},
                        {"training_apk":None}, {"training_provenance":None}, {"live_provenance":None},
                        {"ci_artifacts":{"newsis-field-training":training_zip}},
                        {"checks":{k:True for k in release.EXPENSE_DEVICE_CHECKS}},
                    ):
                        evidence["deferred_android"] = record("deferred.json",dict(deferred,**override));save()
                        self.assertFalse(release.expense_adopted(src),override)
                    evidence["deferred_android"] = record("deferred.json",deferred);save()
                    for key,value in (("head_sha","f"*40),("run_attempt",2),("conclusion","failure"),("event","push")):
                        original = ci[key]; ci[key]=value
                        self.assertFalse(release.expense_adopted(src),key)
                        ci[key]=original
                    jobs[0]["conclusion"]="failure"
                    self.assertFalse(release.expense_adopted(src))
                    jobs[0]["conclusion"]="success"
                    original_digest = live_descriptor["digest"];live_descriptor["digest"]="sha256:"+"0"*64
                    self.assertFalse(release.expense_adopted(src))
                    live_descriptor["digest"]=original_digest
                    # A rehashed private counterfeit must not match the
                    # original hosted artifact bytes.
                    forged_live = record("live-forged.json",dict(live,apk=dict(live["apk"], sha256="9"*64)))
                    evidence["deferred_android"] = record("deferred.json",dict(deferred,live_provenance=forged_live));save()
                    self.assertFalse(release.expense_adopted(src))
                    false_plan=record("plan-forged.json",dict(pending_plan,checks={k:True for k in release.EXPENSE_DEVICE_CHECKS}))
                    evidence["deferred_android"] = record("deferred.json",dict(deferred,post_release_plan=false_plan));save()
                    self.assertFalse(release.expense_adopted(src))
                    evidence["deferred_android"] = record("deferred.json",deferred);save()
                    read.side_effect=responses(live_result="f")
                    self.assertFalse(release.expense_adopted(src))
                    read.side_effect=responses()
                    receipt["maintenance"]=dict(maintenance,not_after=now-1);save()
                    self.assertFalse(release.expense_adopted(src))
                    receipt["maintenance"]=maintenance;save()
                    self.assertTrue(release.expense_adopted(src))
                # Restore the original strict route and its existing tests.
                receipt["scope"]=release.EXPENSE_STRICT_SCOPE
                evidence.pop("deferred_android")
                evidence["physical_android"]=physical_ref
                save()
                self.assertTrue(release.expense_adopted(src))
                protected = root / "verified-schema" / paths[0]
                protected.unlink();protected.symlink_to(src / paths[0])
                with self.assertRaises(ValueError):
                    release.components(paths, src)
                with self.assertRaises(ValueError):
                    release.components([release.EXPENSE_PROXY[0]], src)

    def test_expense_gate_rechecked_after_staging_before_activation(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp).resolve()
            baseline="a"*40;sha="b"*40
            (root/"last").write_text(baseline)
            path=release.EXPENSE_SCHEMA[0]
            def read(*args,**kw):
                if args[:3]==("git","rev-parse","HEAD"):
                    return sha
                if args[:2]==("git","diff"):
                    return path + "\0"
                raise AssertionError(args)
            with (
                patch.object(release,"ROOT",root),patch.object(release,"current"),
                patch.object(release,"read",side_effect=read),patch.object(release,"run"),
                patch.object(release,"build",return_value="backend-image"),
                patch.object(release,"erp_image",return_value="erp-image"),
                patch.object(release,"backup"),patch.object(release,"prepare",return_value=({},[])),
                patch.object(release,"active",return_value=True),
                patch.object(release,"expense_adopted",side_effect=[True,False]) as gate,
                patch.object(release,"expense_acceptance_summary",return_value={"physical_status":"pending-post-release"}),
                patch.object(release,"activate") as activate,
                self.assertRaisesRegex(RuntimeError,"no longer verified before activation"),
            ):
                release.release(sha,1,1)
            self.assertEqual(gate.call_count,2)
            activate.assert_not_called()
            self.assertEqual((root/"last").read_text(),baseline)

    def test_expense_post_activation_guest_and_update_probes_fail_closed(self):
        src=Path("/candidate")
        feed=dict(sha256="a"*64,size=123)
        with (
            patch.object(release,"verify"),
            patch.object(release,"expense_adopted",return_value=True),
            patch.object(release,"expense_feed",return_value=feed),
            patch.object(release,"expense_verify_relay_listener") as relay,
            patch.object(release,"expense_verify_existing_mirror") as mirror,
            patch.object(release,"expense_http_status",side_effect=["403","404","403","404","403","403"]) as http,
        ):
            release.expense_after_activation(src)
            self.assertTrue(any(c.args[0].endswith("/_field-signal") for c in http.call_args_list))
            relay.assert_called_once()
            mirror.assert_called_once_with(feed)
        with (
            patch.object(release,"verify"),
            patch.object(release,"expense_adopted",return_value=True),
            patch.object(release,"expense_http_status",return_value="200"),
            self.assertRaisesRegex(RuntimeError,"guest denial"),
        ):
            release.expense_after_activation(src)
        headers="HTTP/2 200\ncontent-length: 123\ncontent-type: application/vnd.android.package-archive"
        with patch.object(release,"read",return_value=headers) as http:
            release.expense_verify_existing_mirror(feed)
            self.assertIn("--head",http.call_args.args)
            self.assertTrue(http.call_args.args[-1].endswith(feed["sha256"]+".apk"))
        for invalid in (headers.replace("123","99"), headers.replace("application/vnd.android.package-archive","text/html")):
            with patch.object(release,"read",return_value=invalid),self.assertRaises(RuntimeError):
                release.expense_verify_existing_mirror(feed)
        with patch.object(release.subprocess,"run") as listener:
            listener.return_value.stderr="HTTP/1.0 501 Unsupported method ('GET')"
            release.expense_verify_relay_listener()
            self.assertIn("wget",listener.call_args.args[0])
            self.assertNotIn("POST",listener.call_args.args[0])
            listener.return_value.stderr="Connection refused"
            with self.assertRaises(RuntimeError):
                release.expense_verify_relay_listener()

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

    def test_expense_rollback_uses_previous_release_health(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp).resolve(); old=root/"old";old.write_bytes(b"old")
            with (
                patch.object(release,"start"),
                patch.object(release,"verify") as previous,
                self.assertRaisesRegex(RuntimeError,"new expense endpoint unhealthy"),
            ):
                def post():
                    raise RuntimeError("new expense endpoint unhealthy")
                release.activate({old:b"new"},[(root,["field"])],root/"backup",check=post,rollback_check=previous)
            self.assertEqual(old.read_bytes(),b"old")
            previous.assert_called_once()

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
