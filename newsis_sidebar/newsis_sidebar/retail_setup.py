"""Operator-installed, repeatable, additive setup for ERPNext v16. No ledger writes."""

import frappe
from frappe.custom.doctype.custom_field.custom_field import create_custom_fields

from newsis_sidebar import retail
from newsis_sidebar.commerce import LOG, digest


def _profiles():
    candidates = set()
    for link in frappe.get_all(
        LOG,
        filters=dict(kind="Customer", state="Linked"),
        fields=["name", "target", "source_id", "target_type"],
    ):
        if (
            link.target_type != "Customer"
            or not link.source_id
            or link.name != "customer-" + link.source_id
        ):
            raise ValueError(
                "Review invalid website customer mapping before activation"
            )
        candidates.add(link.target)
    for name in candidates:
        group = frappe.db.get_value("Customer", name, "customer_group")
        if group == retail.GROUP:
            continue
        if frappe.db.has_column("Customer", retail.CHANNEL) and frappe.db.get_value(
            "Customer", name, retail.CHANNEL
        ):
            raise ValueError("Existing channel needs manual review")
        email = (
            (frappe.db.get_value("Customer", name, "email_id") or "").strip().lower()
        )
        if not email or not frappe.db.exists(
            LOG,
            dict(
                name="email-" + digest(email),
                target_type="Customer",
                target=name,
                state="Linked",
                kind="Identity",
            ),
        ):
            raise ValueError("Review unverified website identity before activation")
        if group != "RETAIL" or any(
            frappe.db.exists("DocType", dt) and frappe.db.exists(dt, {field: name})
            for dt, field in (
                ("Field Route Stop", "customer"),
                ("Sales Invoice", "customer"),
                ("Delivery Note", "customer"),
                ("Payment Entry", "party"),
                ("Quotation", "party_name"),
            )
        ):
            raise ValueError("Review customer with other activity before activation")
        for order in frappe.get_all(
            "Sales Order", filters={"customer": name}, fields=["name", "po_no"]
        ):
            if not order.po_no or not frappe.db.exists(
                LOG,
                dict(
                    name="order-" + order.po_no,
                    kind="Order",
                    target_type="Sales Order",
                    order_id=order.po_no,
                    target=order.name,
                ),
            ):
                raise ValueError("Review unverified sales order before activation")
        yield name


def install():
    if frappe.session.user != "Administrator":
        raise frappe.PermissionError
    profiles = list(_profiles())
    if (
        frappe.db.exists("Page", "website-retail")
        and frappe.db.get_value("Page", "website-retail", "module") != "Newsis Sidebar"
    ):
        raise ValueError("Unexpected page owner")
    if not frappe.db.exists("Customer Group", retail.GROUP):
        frappe.get_doc(
            doctype="Customer Group",
            customer_group_name=retail.GROUP,
            parent_customer_group="All Customer Groups",
            is_group=0,
        ).insert()
    elif frappe.db.get_value("Customer Group", retail.GROUP, "is_group"):
        raise ValueError("Expected a leaf customer group")
    for role in retail.ROLES:
        if not frappe.db.exists("Role", role):
            if not role.startswith("Website "):
                raise ValueError("Missing built-in role")
            frappe.get_doc(doctype="Role", role_name=role, desk_access=1).insert()
    if not frappe.db.exists("DocType", retail.POLICY):
        frappe.get_doc(
            doctype="DocType",
            name=retail.POLICY,
            custom=1,
            module="Newsis Sidebar",
            autoname="hash",
            allow_rename=0,
            permissions=[
                dict(
                    role="System Manager",
                    read=1,
                    write=0,
                    create=0,
                    delete=0,
                    share=0,
                    email=0,
                    print=0,
                    report=0,
                    export=0,
                )
            ],
            fields=[
                dict(
                    fieldname=k,
                    label=k.replace("_", " ").title(),
                    fieldtype="Int" if k.endswith("_days") else "Check",
                )
                for k in retail.DEFAULTS
            ]
            + [
                dict(fieldname="reason", label="Reason", fieldtype="Small Text", reqd=1)
            ],
        ).insert()
    else:
        policy = frappe.get_doc("DocType", retail.POLICY)
        if (
            not policy.custom
            or policy.module != "Newsis Sidebar"
            or any(
                p.role != "System Manager" or p.write or p.create or p.delete
                for p in policy.permissions
            )
        ):
            raise ValueError("Unexpected retail policy permissions")
    from newsis_sidebar import retail_finance

    retail_finance.install()
    fields = {}
    for dt in retail.DOCUMENTS:
        field = frappe.get_meta(dt, cached=False).get_field(retail.CHANNEL)
        if field:
            if (
                field.fieldtype != "Select"
                or field.options.strip().splitlines() != list(retail.CHANNELS)
                or not field.read_only
            ):
                raise ValueError("Unexpected channel field")
            continue
        fields[dt] = [
            dict(
                fieldname=retail.CHANNEL,
                label="Sales Channel",
                fieldtype="Select",
                options="\n" + "\n".join(retail.CHANNELS),
                read_only=1,
                no_copy=1,
                in_standard_filter=1,
                search_index=1,
                insert_after="customer_group"
                if dt == "Customer"
                else "party"
                if dt == "Payment Entry"
                else "customer",
            )
        ]
    if fields:
        create_custom_fields(fields, update=False)
    for page in ("website_retail", "wholesale_desk"):
        name = page.replace("_", "-")
        if (
            frappe.db.exists("Page", name)
            and frappe.db.get_value("Page", name, "module") != "Newsis Sidebar"
        ):
            raise ValueError("Unexpected page owner")
        frappe.reload_doc("newsis_sidebar", "page", page)
    # Schema changes above use MariaDB DDL. Customer changes below form one transaction.
    if profiles and set(_profiles()) != set(profiles):
        raise ValueError("Website profile scope changed during setup")
    for name in profiles:
        customer = frappe.get_doc("Customer", name, for_update=True)
        if customer.customer_group != "RETAIL":
            raise ValueError("Website profile changed during setup")
        customer.flags.newsis_verified_retail = True
        customer.customer_group = retail.GROUP
        customer.save()
    frappe.clear_cache()
    return {"profiles_classified": len(profiles), "voucher_updates": 0}
