"""Apply Newsis defaults from a bench container after installing HRMS."""
import os
import sys

import frappe
from frappe.custom.doctype.property_setter.property_setter import make_property_setter


def configure():
    if "hrms" not in frappe.get_installed_apps():
        raise RuntimeError("Install HRMS before configuring monthly payroll")
    company = frappe.get_doc("Company", {"abbr": "NCH"})
    if company.default_currency != "LKR":
        raise RuntimeError("Expected Newsis in LKR")
    for dt in ("Payroll Entry", "Salary Structure"):
        field = frappe.get_meta(dt).get_field("payroll_frequency")
        if "Monthly" not in field.options.splitlines():
            raise RuntimeError(f"Monthly not supported by {dt}")
        if field.default != "Monthly":
            make_property_setter(dt, "payroll_frequency", "default", "Monthly", "Text",
                                 is_system_generated=False)
            frappe.clear_cache(doctype=dt)
        if frappe.get_meta(dt, cached=False).get_field("payroll_frequency").default != "Monthly":
            raise RuntimeError(f"Could not set {dt} default")
        print(dt, "Monthly")
    # Keep payroll runs manual. Do not email salary PDFs without a delivery policy.
    payroll = frappe.get_single("Payroll Settings")
    if payroll.email_salary_slip_to_employee:
        payroll.email_salary_slip_to_employee = 0
        payroll.save()
    print("Company", company.abbr, company.default_currency)
    for dt in ("Employee", "Leave Type", "Leave Allocation", "Attendance", "Shift Type",
               "Salary Structure", "Salary Slip", "Payroll Entry"):
        print(dt, frappe.db.count(dt))


if __name__ == "__main__":
    frappe.init(site=sys.argv[1], sites_path=os.path.abspath("sites"))
    frappe.connect()
    try:
        configure()
        frappe.db.commit()
    except Exception:
        frappe.db.rollback()
        raise
    finally:
        frappe.destroy()
