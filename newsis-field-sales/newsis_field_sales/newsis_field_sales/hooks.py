app_name = "newsis_field_sales"
app_title = "NEWSIS Field Sales"
app_publisher = "NEWSIS"
app_description = "Route assignments, van billing and collection reconciliation"
app_email = "info@newsis.lk"
app_license = "Proprietary"
required_apps = ["erpnext"]
after_install = "newsis_field_sales.install.configure_roles"
after_migrate = "newsis_field_sales.install.configure_roles"
doc_events = {
    "Sales Invoice": {
        "on_submit": "newsis_field_sales.customer_sms.invoice_submitted",
        "before_cancel": "newsis_field_sales.bottles.invoice_cancelled",
    },
    "Payment Entry": {"on_submit": "newsis_field_sales.customer_sms.payment_received"},
    "Stock Entry": {
        "validate": "newsis_field_sales.bottles.guard_stock_entry",
        "before_cancel": "newsis_field_sales.bottles.guard_stock_entry",
    },
    "Journal Entry": {"before_cancel": "newsis_field_sales.bottles.guard_journal_entry"},
    "Work Order": {"validate": "newsis_field_sales.bottles.guard_work_order"},
}
scheduler_events = {
    "hourly": [
        "newsis_field_sales.notifications.retry_pending",
        "newsis_field_sales.attendance.sync_hr",
    ],
    "daily": [
        "newsis_field_sales.attendance.expire_evidence",
        "newsis_field_sales.payments.deposit_reminders",
    ],
    "cron": {
        "*/5 * * * *": ["newsis_field_sales.reporting.send_daily_reports"],
        "* * * * *": ["newsis_field_sales.customer_sms.dispatch"],
    },
}
extend_doctype_class = {
    "Sales Invoice": ["newsis_field_sales.sales_approval.FieldCredit"],
    "Sales Order": ["newsis_field_sales.sales_approval.FieldCredit"],
    "Auto Email Report": ["newsis_field_sales.confidential.ConfidentialAutoEmail"],
}
permission_query_conditions = {
    "Customer": "newsis_field_sales.visibility.customers",
    "Sales Invoice": "newsis_field_sales.visibility.invoices",
}
has_permission = {
    "Customer": "newsis_field_sales.visibility.allowed",
    "Sales Invoice": "newsis_field_sales.visibility.allowed",
}

doctype_js = {
    "Address": "public/js/address.js",
    "Customer": "public/js/customer_overview.js",
}
extend_bootinfo = "newsis_field_sales.customer_sms.boot"

auth_hooks = ["newsis_field_sales.confidential.request_guard"]
after_request = ["newsis_field_sales.confidential.after_response"]
