"""The new release gate is an attestation, never a migration or role installer."""

import json
import tempfile
import time
import unittest
from pathlib import Path
from unittest.mock import patch

import release


class ConfidentialAdoption(unittest.TestCase):
    def fixture(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root = Path(tmp.name).resolve()
        src = root / "src"
        repo = Path(__file__).resolve().parents[2]
        schema = (repo / release.CONFIDENTIAL_SCHEMA).read_bytes()
        self.assertEqual(
            release.digest(repo / release.CONFIDENTIAL_SCHEMA), release.CONFIDENTIAL_SHA
        )
        for origin in (src, root / "verified-schema"):
            path = origin / release.CONFIDENTIAL_SCHEMA
            path.parent.mkdir(parents=True)
            path.write_bytes(schema)
        controller = src / "deploy/ci/release.py"
        controller.parent.mkdir(parents=True)
        controller.write_bytes(Path(release.__file__).read_bytes())
        last, tree = "1" * 40, "2" * 40
        (root / "last").write_text(last)
        evidence = root / "operator-evidence" / release.CONFIDENTIAL_SCOPE
        evidence.mkdir(parents=True)
        evidence.chmod(0o700)
        evidence.parent.chmod(0o700)
        ctx = dict(
            scope=release.CONFIDENTIAL_SCOPE,
            candidate_tree=tree,
            previous_release=last,
            controller_sha256=release.digest(controller),
            schema_sha256=release.CONFIDENTIAL_SHA,
        )
        now = int(time.time())
        consent = dict(
            **ctx,
            sites=[s for _, s in release.CONFIDENTIAL_SITES],
            decision="owner-approved-dormant-schema-only",
            not_before=now - 300,
            approved_at=now - 250,
            not_after=now + 900,
        )

        def write(name, value):
            p = evidence / name
            p.write_text(json.dumps(value))
            p.chmod(0o600)
            return dict(path=str(p.relative_to(root)), sha256=release.digest(p))

        consent["authorization_ref"] = write(
            "owner-consent.json", {"fixture": "synthetic approval evidence"}
        )
        record = dict(
            **ctx,
            adopted_at=now - 30,
            approval=write("approval.json", consent),
            sites={},
        )
        for _, site in release.CONFIDENTIAL_SITES:
            result = dict(
                **ctx,
                site=site,
                backup_sha256="a" * 64,
                adopted_at=now - 60,
                before_journal="absent",
                after_journal_rows=0,
                restore_verified=True,
                idempotent_reload_verified=True,
                other_schema_unchanged=True,
                roles_config_unchanged=True,
                metadata_match=True,
                unique_index_verified=True,
                proof=write(
                    f"{site}-proof.json",
                    {"actual": "synthetic fixture for policy tests"},
                ),
            )
            record["sites"][site] = write(f"{site}-adoption.json", result)
        receipt = evidence / "adoption.json"
        write("adoption.json", record)
        statuses = {s: "t" for _, s in release.CONFIDENTIAL_SITES}
        actual_calls = []

        def runner(*args, cwd=None):
            if args[:3] == ("git", "rev-parse", "HEAD^{tree}"):
                self.assertEqual(cwd, src)
                return tree
            self.assertEqual(args[:2], ("docker", "exec"))
            self.assertEqual(args[3:5], ("env/bin/python", "-c"))
            self.assertEqual(args[5], release.CONFIDENTIAL_CHECK)
            self.assertIn((args[2], args[6]), release.CONFIDENTIAL_SITES)
            self.assertEqual(args[7].encode(), schema)
            actual_calls.append(args[6])
            return statuses[args[6]]

        def mutate_record(mutator):
            data = json.loads(receipt.read_text())
            mutator(data)
            write("adoption.json", data)

        return (
            root,
            src,
            evidence,
            receipt,
            record,
            statuses,
            actual_calls,
            runner,
            write,
            mutate_record,
        )

    def test_exact_dormant_operator_gate(self):
        root, src, evidence, receipt, record, states, calls, run, write, mut = (
            self.fixture()
        )
        with (
            patch.object(release, "ROOT", root),
            patch.object(release, "read", side_effect=run),
        ):
            self.assertIsNone(release.confidential_adopted(None))
            with self.assertRaisesRegex(ValueError, "dormant confidential"):
                release.components([release.CONFIDENTIAL_SCHEMA])
            self.assertEqual(
                release.components([release.CONFIDENTIAL_SCHEMA], src),
                {"erp", "orders"},
            )
            self.assertEqual(calls, [s for _, s in release.CONFIDENTIAL_SITES])
            with self.assertRaisesRegex(ValueError, "Operator-managed infrastructure"):
                release.components(
                    [
                        release.CONFIDENTIAL_SCHEMA,
                        f"{release.DOCTYPES}/unrelated/unrelated.json",
                    ],
                    src,
                )
            changed = src / release.CONFIDENTIAL_SCHEMA
            original = changed.read_bytes()
            changed.write_bytes(original + b"\n")
            self.assertIsNone(release.confidential_adopted(src))
            changed.write_bytes(original)
            for site in states:
                states[site] = "f"
                self.assertIsNone(release.confidential_adopted(src), site)
                states[site] = "t"

    def test_wrong_tree_baseline_unprotected_or_altered_proof(self):
        root, src, evidence, receipt, record, states, calls, run, write, mut = (
            self.fixture()
        )
        with (
            patch.object(release, "ROOT", root),
            patch.object(release, "read", side_effect=run),
        ):
            for field, val in (
                ("candidate_tree", "9" * 40),
                ("previous_release", "8" * 40),
                ("controller_sha256", "0" * 64),
                ("schema_sha256", "f" * 64),
            ):
                mut(lambda item: item.update({field: val}))
                self.assertIsNone(release.confidential_adopted(src), field)
                write("adoption.json", record)
            receipt.chmod(0o644)
            self.assertIsNone(release.confidential_adopted(src))
            receipt.chmod(0o600)
            proof = evidence / f"{release.SITE}-proof.json"
            old = proof.read_bytes()
            proof.write_bytes(b"altered")
            self.assertIsNone(release.confidential_adopted(src))
            proof.write_bytes(old)
            approval = evidence / "approval.json"
            old = approval.read_bytes()
            approval.write_bytes(b"{}")
            self.assertIsNone(release.confidential_adopted(src))
            approval.write_bytes(old)
            owner = evidence / "owner-consent.json"
            actual = owner.read_bytes()
            owner.write_bytes(b"altered owner evidence")
            self.assertIsNone(release.confidential_adopted(src))
            owner.write_bytes(actual)
            site_record = evidence / f"{release.SITE}-adoption.json"
            original = json.loads(site_record.read_text())
            for flag, value in (
                ("after_journal_rows", 1),
                ("roles_config_unchanged", False),
                ("metadata_match", False),
                ("restore_verified", False),
            ):
                changed = dict(original)
                changed[flag] = value
                ref = write(site_record.name, changed)
                mut(lambda data: data["sites"].update({release.SITE: ref}))
                self.assertIsNone(release.confidential_adopted(src), flag)
                write(site_record.name, original)
                write("adoption.json", record)
            self.assertIsNotNone(release.confidential_adopted(src))
            receipt.unlink()
            self.assertIsNone(release.confidential_adopted(src))
