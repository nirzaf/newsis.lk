"""Describe physical balances on each side of a stock voucher. Never write a Bin."""

from collections import defaultdict
from decimal import Decimal
from email.message import EmailMessage
from email.utils import formatdate, make_msgid
from html import escape

import frappe
from frappe import _


def _qty(number):
    return Decimal(str(number or 0))


def movements(doc, operation):
    """A transfer has two legs. Aggregate repeated items in the same warehouse."""
    changes = defaultdict(Decimal)
    for item in doc.items:
        if doc.doctype == "Stock Reconciliation":
            changes[item.item_code, item.warehouse] += _qty(item.qty) - _qty(item.current_qty)
        else:
            units = _qty(item.transfer_qty)
            if item.s_warehouse:
                changes[item.item_code, item.s_warehouse] -= units
            if item.t_warehouse:
                changes[item.item_code, item.t_warehouse] += units
    if operation == "cancel":
        return {key: -delta for key, delta in changes.items()}
    return dict(changes)


def projection(doc, operation, before):
    changes = movements(doc, operation)
    result = {key: old + changes[key] for key, old in before.items()}
    if (
        doc.doctype == "Stock Reconciliation"
        and operation == "submit"
        and not doc.get("set_posting_time")
    ):
        # A plain physical count replaces the current balance, even if stock
        # moved since the draft was saved. A batch count adjusts only that lot.
        for item in doc.items:
            if not (item.get("batch_no") or item.get("serial_and_batch_bundle")):
                result[item.item_code, item.warehouse] = _qty(item.qty)
    return result


def balances(keys, *, lock=False):
    if not keys:
        frappe.throw(_("The stock document has no warehouse quantities."))
    table = frappe.qb.DocType("Bin")
    query = (
        frappe.qb.from_(table)
        .select(table.item_code, table.warehouse, table.actual_qty)
        .where(table.item_code.isin(sorted({sku for sku, _warehouse in keys})))
        .where(table.warehouse.isin(sorted({warehouse for _sku, warehouse in keys})))
        .orderby(table.item_code, table.warehouse)
    )
    if lock:
        query = query.for_update()
    found = {(sku, warehouse): _qty(qty) for sku, warehouse, qty in query.run()}
    return {key: found.get(key, Decimal(0)) for key in sorted(keys)}


def _number(n):
    return format(n.normalize(), "f") if n else "0"


def _html(value):
    return escape(str(value or ""))


def message(doc, operation, before, after, reference, *, approval=False):
    actor = frappe.session.user
    products = {i.item_code: i for i in doc.items}
    headers = [
        "Before",
        "Proposed" if approval else "After",
        "Change",
        "Unit",
    ]
    rows = []
    for key, old in before.items():
        sku, warehouse = key
        item = products[sku]
        values = (
            _number(old),
            _number(after[key]),
            _number(after[key] - old),
            item.stock_uom,
        )
        # Keep the numeric comparison legible even in narrow email clients.
        rows.append(
            '<tr><th colspan="4" align="left" style="background:#f3f6f4">'
            f"{_html(item.item_name or sku)} ({_html(sku)}) · {_html(warehouse)}</th></tr>"
            + "<tr>"
            + "".join(f"<td>{_html(x)}</td>" for x in values)
            + "</tr>"
        )
    title = "Review an inventory adjustment" if approval else "Inventory changed"
    guidance = (
        "Review the requester, voucher and all proposed quantities before sharing the code."
        if approval
        else "Check the final quantities against the voucher. Report unexpected changes to the inventory manager."
    )
    product_count = len({sku for sku, _ in before})
    warehouse_count = len({warehouse for _, warehouse in before})
    date_label = "Requested" if approval else "Changed"
    action = "Cancel" if operation == "cancel" else "Submit"
    when = frappe.utils.now_datetime().strftime("%Y-%m-%d %H:%M:%S")
    posted = f"{doc.posting_date} {doc.posting_time or ''}"
    if approval and not doc.get("set_posting_time") and operation == "submit":
        posted = "At submission"
    return (
        '<div style="font:15px/1.5 Arial,sans-serif;color:#20332e;overflow-wrap:anywhere">'
        '<div style="background:#004f43;color:#fff;padding:14px 18px;border-bottom:3px solid #c79a54">'
        "<b>NEWSIS</b> · Inventory control</div>"
        f'<h2 style="color:#143f35">{title}</h2><p>{guidance}</p>'
        '<div style="background:#edf6f1;padding:10px 12px;font-size:13px">'
        f'<span style="display:inline-block">Products <b>{product_count}</b></span> &nbsp; '
        f'<span style="display:inline-block">Warehouses <b>{warehouse_count}</b></span> &nbsp; '
        f'<span style="display:inline-block">Stock lines <b>{len(rows)}</b></span></div>'
        f"<p><b>{action} {_html(doc.doctype)} {_html(doc.name)}</b> · {_html(doc.purpose)}<br>"
        f"Company: {_html(doc.company)}<br>"
        f"{date_label} by: {_html(frappe.utils.get_fullname(actor))} ({_html(actor)})<br>"
        f"{date_label}: {when} ({_html(frappe.utils.get_system_timezone())})<br>"
        f"ERP posting: {_html(posted)}<br>Approval reference: {_html(reference)}</p>"
        '<table border="1" cellpadding="4" cellspacing="0" width="100%" '
        'style="border-collapse:collapse;border-color:#c2d5cd;font-size:13px">'
        '<thead><tr style="background:#edf6f1">' + "".join(f"<th>{h}</th>" for h in headers) + "</tr></thead>"
        "<tbody>"
        + "".join(rows)
        + "</tbody></table>"
        + (
            "<p>Proposed counts are estimates in stock units. Review backdated and batch entries in ERPNext.</p>"
            if approval
            else ""
        )
        + (f"<p>Remarks: {_html(doc.get('remarks'))}</p>" if doc.get("remarks") else "")
        + "</div>"
    )


def send_code(recipient, body, code):
    """Use the site's SMTP account directly. A live code must never appear in Email Queue."""
    from frappe.email.doctype.email_account.email_account import EmailAccount

    if frappe.are_emails_muted() or frappe.utils.cint(frappe.db.get_default("suspend_email_queue")):
        frappe.throw(_("Outgoing mail is paused. Stock approval is unavailable."))
    try:
        account = EmailAccount.find_default_outgoing()
        mail = EmailMessage()
        mail["From"] = account.email_id
        mail["To"] = recipient
        mail["Subject"] = "NEWSIS inventory approval requested"
        mail["Message-ID"] = make_msgid(domain=account.email_id.rpartition("@")[2])
        mail["Date"] = formatdate(localtime=False)
        mail.set_content(
            body
            + "<p>Share this code only with the named requester after checking this exact change. "
            "If the request is unexpected, withhold the code and investigate.</p>"
            '<p style="background:#edf6f1;color:#004f43;padding:16px">One-time code: '
            f'<strong style="font: bold 22px monospace;letter-spacing:3px">{_html(code)}</strong>'
            "<br>Valid for 10 minutes for this request only.</p>",
            subtype="html",
        )
        rejected = account.get_smtp_server().session.send_message(
            mail, from_addr=account.email_id, to_addrs=[recipient]
        )
        if not rejected:
            return
    except Exception:
        # Never put a relay error, MIME body or secret in a user-visible traceback.
        pass
    frappe.throw(_("Could not email the administrator. No approval was issued. Please retry."))


def queue_receipt(doc, recipient, body):
    # Frappe inserts Email Queue in the voucher transaction. Delivery starts after commit.
    queue = frappe.sendmail(
        recipients=[recipient],
        subject="NEWSIS inventory change confirmed",
        message=body,
        reference_doctype=doc.doctype,
        reference_name=doc.name,
        add_unsubscribe_link=False,
        add_css=False,
        now=True,
    )
    if not queue:
        frappe.throw(_("Could not queue the inventory audit email. The change was stopped."))
