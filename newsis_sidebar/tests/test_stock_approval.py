"""Fast isolated inventory approval checks, with no site, credentials or outbound mail."""

import secrets
import sys
import unittest
from datetime import datetime, time
from decimal import Decimal
from types import SimpleNamespace as Obj
from unittest.mock import Mock, patch


class Denied(Exception):
    pass


class Row(Obj):
    def get(self, field, default=None):
        return getattr(self, field, default)


class Cache(dict):
    def make_key(self, name):
        return name.encode()

    def incr(self, key):
        self[key] = self.get(key, 0) + 1
        return self[key]

    def expire(self, key, ttl):
        pass

    def set_value(self, key, value, expires_in_sec):
        assert 0 < expires_in_sec <= 600
        self[self.make_key(key)] = value.copy()

    def get_value(self, key, expires, use_local_cache):
        assert expires and not use_local_cache
        return self.get(self.make_key(key))

    def delete(self, *keys):
        count = 0
        for key in keys:
            count += int(self.pop(key, None) is not None)
        return count


def deny(message, *args):
    raise Denied(message)


with patch.dict(sys.modules, {"frappe": Obj(whitelist=lambda **kw: lambda fn: fn, _=str)}):
    from newsis_sidebar.newsis_sidebar import stock_approval as guard
    from newsis_sidebar.newsis_sidebar import stock_notice as notice


class ApprovalTests(unittest.TestCase):
    def setUp(self):
        self.admin = "approver@example.com"
        self.doc = Row(
            doctype="Stock Entry",
            name="ST-1",
            modified="rev1",
            docstatus=0,
            _action="submit",
            stock_entry_type="Material Transfer",
            purpose="Material Transfer",
            company="Training",
            posting_date="2026-05-01",
            posting_time=time(),
            check_permission=Mock(),
            remarks="<img src=x> & test",
            items=[
                Row(
                    name="leg1",
                    item_code="X",
                    item_name="A & B",
                    qty=2,
                    transfer_qty=4,
                    s_warehouse="A",
                    t_warehouse="B",
                    stock_uom="Nos",
                )
            ],
        )
        self.doc.get_doc_before_save = lambda: self.doc
        self.site = Obj(
            session=Obj(user="counter@example.com", sid="synthetic"),
            flags={},
            local=Obj(),
            cache=Cache(),
            get_doc=Mock(return_value=self.doc),
            throw=deny,
            PermissionError=Denied,
            conf={"newsis_erp_admin_user": self.admin, "encryption_key": secrets.token_hex()},
            get_cached_value=lambda *args: self.admin,
            form_dict={},
            utils=Obj(
                flt=lambda x: float(x or 0),
                get_fullname=lambda u: "Test counter",
                now_datetime=datetime.now,
                get_system_timezone=lambda: "Asia/Colombo",
            ),
        )
        self.args = self.doc.doctype, self.doc.name, "submit"
        self.stock = {("X", "A"): Decimal(10), ("X", "B"): Decimal(3)}
        self.send = Mock()
        self.receipt = Mock()
        for module, attr, value in [
            (guard, "frappe", self.site),
            (guard, "login_host", lambda user: guard.ADMIN),
            (notice, "frappe", self.site),
            (notice, "balances", lambda *a, **kw: self.stock.copy()),
            (notice, "send_code", self.send),
            (notice, "queue_receipt", self.receipt),
        ]:
            replacement = patch.object(module, attr, value)
            replacement.start()
            self.addCleanup(replacement.stop)

    def request(self):
        response = guard.request_code(*self.args)
        self.assertTrue(response["required"])
        recipient, _, code = self.send.call_args.args
        self.assertEqual(recipient, self.admin)
        self.assertRegex(code, r"^[0-9]{6}$")
        self.assertEqual(set(response), {"required", "reference", "sent"})
        return code

    def test_two_warehouse_receipt_single_use_and_no_plaintext(self):
        code = self.request()
        state = guard._read(guard._key(self.doc, "submit"))
        self.assertNotIn(code, state.values())
        self.assertNotIn("<img", self.send.call_args.args[1])
        self.assertTrue(guard.verify_code(*self.args, code)["approved"])
        with self.assertRaises(Denied):
            guard.verify_code(*self.args, code)
        guard.before_adjustment(self.doc, "before_validate")
        self.stock = {("X", "A"): Decimal(6), ("X", "B"): Decimal(7)}
        guard.after_adjustment(self.doc, "on_submit")
        self.receipt.assert_called_once()
        html = self.receipt.call_args.args[-1]
        for content in [
            "Check the final quantities",
            "Products <b>1</b>",
            "Warehouses <b>2</b>",
            "Stock lines <b>2</b>",
            "A &amp; B (X) · A",
            "A &amp; B (X) · B",
            "counter@example.com",
            "Asia/Colombo",
            "<td>10</td><td>6</td>",
            "<td>3</td><td>7</td>",
            state["reference"],
        ]:
            self.assertIn(content, html)
        with self.assertRaises(Denied):
            guard.after_adjustment(self.doc, "on_submit")
        with self.assertRaises(Denied):
            guard.before_adjustment(self.doc, "before_validate")
        self.receipt.assert_called_once()

    def test_attempts_throttling_expiry_and_replacement(self):
        with patch.object(guard.time, "time", return_value=200000) as clock:
            code = self.request()
            self.request()
            self.send.assert_called_once()
            with self.assertRaises(Denied):
                guard.request_code(*self.args, resend=1)
            for _ in range(5):
                with self.assertRaises(Denied):
                    guard.verify_code(*self.args, "incorrect")
            with self.assertRaises(Denied):
                guard.verify_code(*self.args, code)
            clock.return_value += 61
            next_code = self.request()
            self.assertEqual(self.send.call_count, 2)
            clock.return_value += 600
            with self.assertRaises(Denied):
                guard.verify_code(*self.args, next_code)

    def test_binding_to_actor_session_version_action_admin_and_stock(self):
        for change in ("actor", "session", "version", "action", "admin", "balance", "line"):
            with self.subTest(change=change):
                with patch.object(self.site, "cache", Cache()):
                    code = self.request()
                    args = self.args
                    if change == "actor":
                        self.site.session.user = "different@example.com"
                    if change == "session":
                        self.site.session.sid = "other"
                    if change == "version":
                        self.doc.modified = "rev2"
                    if change == "action":
                        args = (*args[:2], "cancel")
                    if change == "admin":
                        self.admin = "other@example.com"
                        self.site.conf["newsis_erp_admin_user"] = self.admin
                    if change == "balance":
                        self.stock["X", "A"] += 1
                    if change == "line":
                        self.doc.items[0].qty += 1
                    with self.assertRaises(Denied):
                        guard.verify_code(*args, code)

    def test_after_verification_change_fails_closed(self):
        guard.verify_code(*self.args, self.request())
        self.stock["X", "A"] += 1
        with self.assertRaises(Denied):
            guard.before_adjustment(self.doc, "before_validate")
        self.receipt.assert_not_called()

    def test_no_permission_or_delivery_means_no_grant(self):
        self.doc.check_permission.side_effect = Denied("forbidden")
        with self.assertRaises(Denied):
            self.request()
        self.send.assert_not_called()
        self.doc.check_permission.side_effect = None
        self.send.side_effect = Denied("mail unavailable")
        with self.assertRaises(Denied):
            self.request()
        self.assertFalse(guard._read(guard._key(self.doc, "submit")))
        with self.assertRaises(Denied):
            guard.after_adjustment(self.doc, "on_submit")

    def test_admin_keeps_email_trail_and_no_client_flag_bypass(self):
        self.doc.flags = Row(ignore_permissions=True, newsis_vehicle_transfer=self.doc)
        with self.assertRaises(Denied):
            guard.before_adjustment(self.doc, "before_validate")
        self.send.reset_mock()
        for user in (self.admin, "Administrator"):
            self.site.session.user = user
            self.assertFalse(guard.request_code(*self.args)["required"])
            guard.before_adjustment(self.doc, "before_validate")
            guard.after_adjustment(self.doc, "on_submit")
        self.send.assert_not_called()
        self.assertEqual(self.receipt.call_count, 2)

    def test_balance_projections(self):
        self.doc.items *= 2
        self.assertEqual(notice.movements(self.doc, "cancel"), {("X", "A"): 8, ("X", "B"): -8})
        self.doc.doctype = "Stock Reconciliation"
        self.doc.items = [Row(item_code="X", warehouse="A", qty=0, current_qty=11)]
        self.assertEqual(notice.movements(self.doc, "submit"), {("X", "A"): -11})
        self.assertEqual(notice.projection(self.doc, "submit", {("X", "A"): 14}), {("X", "A"): 0})

    def test_resend_invalidates_previous_code_and_limits_email_volume(self):
        with (
            patch.object(guard.time, "time", return_value=200000) as clock,
            patch.object(guard.secrets, "randbelow", side_effect=[1, 2]),
        ):
            first = self.request()
            clock.return_value += 61
            guard.request_code(*self.args, resend=1)
            latest = self.send.call_args.args[-1]
            with self.assertRaises(Denied):
                guard.verify_code(*self.args, first)
            self.assertTrue(guard.verify_code(*self.args, latest)["approved"])
            self.site.cache.incr = Mock(return_value=21)
            self.doc.name = "Another voucher"
            with self.assertRaises(Denied):
                guard.request_code(*self.args)
            self.assertEqual(self.send.call_count, 2)

    def test_missing_designation_is_not_an_exemption_for_staff(self):
        self.site.conf.pop("newsis_erp_admin_user")
        with self.assertRaises(Denied):
            guard.request_code(*self.args)
        with self.assertRaises(Denied):
            guard.before_adjustment(self.doc, "before_validate")
        self.send.assert_not_called()

    def test_expiry_racing_with_consumption_does_not_authorize(self):
        code = self.request()
        with patch.object(self.site.cache, "delete", return_value=0), self.assertRaises(Denied):
            guard.verify_code(*self.args, code)
        self.assertFalse(guard._read(guard._key(self.doc, "submit") + ":post"))


class ApprovalMailTests(unittest.TestCase):
    def test_private_delivery_and_failure(self):
        recipient = "reviewer@example.com"
        code = f"{secrets.randbelow(1_000_000):06d}"
        account = Mock(email_id="mail@example.com")
        smtp = account.get_smtp_server.return_value.session
        smtp.send_message.return_value = {}
        module = Obj(EmailAccount=Obj(find_default_outgoing=lambda: account))
        site = Obj(
            are_emails_muted=lambda: False,
            throw=deny,
            sendmail=Mock(),
            utils=Obj(cint=int),
            db=Obj(get_default=lambda key: 0),
        )
        with (
            patch.dict(sys.modules, {"frappe.email.doctype.email_account.email_account": module}),
            patch.object(notice, "frappe", site),
        ):
            notice.send_code(recipient, "<p>Test document</p>", code)
            mail = smtp.send_message.call_args.args[0]
            self.assertEqual([recipient], smtp.send_message.call_args.kwargs["to_addrs"])
            self.assertNotIn(code, mail["Subject"])
            self.assertIn(code, mail.get_content())
            self.assertIn("10 minutes for this request only", mail.get_content())
            self.assertIn("withhold the code", mail.get_content())
            site.sendmail.assert_not_called()
            smtp.send_message.side_effect = OSError("unavailable")
            with self.assertRaisesRegex(Denied, "Could not email"):
                notice.send_code(recipient, "Test", code)
            site.are_emails_muted = lambda: True
            with self.assertRaisesRegex(Denied, "paused"):
                notice.send_code(recipient, "Test", code)
            self.assertEqual(smtp.send_message.call_count, 2)
