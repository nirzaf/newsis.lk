app_name = "newsis_sidebar"
app_title = "Newsis Sidebar"
app_publisher = "NEWSIS"
app_description = "Colorful module and workspace icons for Desk"
app_email = "info@newsis.lk"
app_license = "Proprietary"
app_include_css = ["/assets/newsis_sidebar/css/sidebar.css?v=1.2.0"]
web_include_js = ["/assets/newsis_sidebar/js/login-host.js?v=2"]
app_include_js = [
    "/assets/newsis_sidebar/js/customer-sms.js?v=2",
    "/assets/newsis_sidebar/js/fiscal.js?v=1",
    "/assets/newsis_sidebar/js/desk-portal.js?v=2",
    "/assets/newsis_sidebar/js/workspace-tiles.js?v=1.2.0",
]
before_request = ["newsis_sidebar.observability.before_request"]
after_request = ["newsis_sidebar.access.after_request", "newsis_sidebar.observability.after_request"]
on_login = "newsis_sidebar.access.on_login"
auth_hooks = ["newsis_sidebar.access.check_request"]
extend_doctype_class = {"User": ["newsis_sidebar.access.HostAwareUser"]}

_stock_forms = ("Stock Reconciliation", "Stock Entry")
doctype_js = {dt: "public/js/stock-approval.js" for dt in _stock_forms}
doc_events = {
    dt: {
        "before_validate": "newsis_sidebar.stock_approval.before_adjustment",
        "before_cancel": "newsis_sidebar.stock_approval.before_adjustment",
        "on_submit": "newsis_sidebar.stock_approval.after_adjustment",
        "on_cancel": "newsis_sidebar.stock_approval.after_adjustment",
    }
    for dt in _stock_forms
}

doctype_js["Item"] = "public/js/raw-material.js"
doc_events["Item"] = {
    "before_naming": "newsis_sidebar.raw_material.assign_code",
    "validate": "newsis_sidebar.raw_material.validate_code",
}

# Page scripts load only on the retail route. Desk startup has no dependency on them.
page_js = {"website-retail": ["retail_settings.js", "retail_finance.js", "retail_dashboard.js"]}
extend_bootinfo = "newsis_sidebar.retail.boot"
_channels = ("Customer", "Sales Order", "Sales Invoice", "Delivery Note", "Payment Entry")
for _dt in _channels:
    doc_events[_dt] = {"validate": "newsis_sidebar.retail.classify"}
_private = (*_channels, "Contact", "Address", "QTS Sync Record")
permission_query_conditions = {dt: "newsis_sidebar.retail.conditions" for dt in _private}
has_permission = {dt: "newsis_sidebar.retail.allowed" for dt in _private}
override_whitelisted_methods = {
    "frappe.utils.global_search.search": "newsis_sidebar.retail.global_search",
}

extend_doctype_class.update({
    "Insights Query v3": ["newsis_sidebar.fiscal.FiscalQuery"],
    "Insights Chart v3": ["newsis_sidebar.fiscal.FiscalChart"],
})
