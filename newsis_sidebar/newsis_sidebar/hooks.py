app_name = "newsis_sidebar"
app_title = "Newsis Sidebar"
app_publisher = "NEWSIS"
app_description = "Colorful module and workspace icons for Desk"
app_email = "info@newsis.lk"
app_license = "Proprietary"
app_include_css = ["/assets/newsis_sidebar/css/sidebar.css?v=1.2.0"]
web_include_js = ["/assets/newsis_sidebar/js/login-host.js?v=2"]
app_include_js = [
    "/assets/newsis_sidebar/js/customer-sms.js?v=1",
    "/assets/newsis_sidebar/js/desk-portal.js?v=2",
    "/assets/newsis_sidebar/js/workspace-tiles.js?v=1.2.0",
]
after_request = ["newsis_sidebar.access.after_request"]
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
