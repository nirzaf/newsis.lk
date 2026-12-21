app_name = "newsis_sidebar"
app_title = "Newsis Sidebar"
app_publisher = "NEWSIS"
app_description = "Colorful module and workspace icons for Desk"
app_email = "info@newsis.lk"
app_license = "Proprietary"
app_include_css = ["/assets/newsis_sidebar/css/sidebar.css?v=1.1.0"]
web_include_js = ["/assets/newsis_sidebar/js/login-host.js?v=2"]
app_include_js = ["/assets/newsis_sidebar/js/desk-portal.js?v=2"]
after_request = ["newsis_sidebar.access.after_request"]
on_login = "newsis_sidebar.access.on_login"
auth_hooks = ["newsis_sidebar.access.check_request"]
extend_doctype_class = {"User": ["newsis_sidebar.access.HostAwareUser"]}
