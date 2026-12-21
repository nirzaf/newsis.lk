app_name = "newsis_field_sales"
app_title = "NEWSIS Field Sales"
app_publisher = "NEWSIS"
app_description = "Route assignments, van billing and collection reconciliation"
app_email = "info@newsis.lk"
app_license = "Proprietary"
required_apps = ["erpnext"]
after_install = "newsis_field_sales.install.configure_roles"
after_migrate = "newsis_field_sales.install.configure_roles"
scheduler_events = {"hourly": ["newsis_field_sales.notifications.retry_pending"]}
permission_query_conditions = {
    "Customer": "newsis_field_sales.visibility.customers",
    "Sales Invoice": "newsis_field_sales.visibility.invoices",
}
has_permission = {
    "Customer": "newsis_field_sales.visibility.allowed",
    "Sales Invoice": "newsis_field_sales.visibility.allowed",
}
