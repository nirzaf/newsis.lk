# NEWSIS sidebar

Frappe 16 Desk styling and login-host enforcement. See [ERPNext access](../ERPNext.md#access-and-service-status) before deploying. The stylesheet uses native SVGs and the existing
buttons, labels and permissions. Setup icons use named colors. Other workspace
rows inherit a six-color palette. Check the desktop dock, Home dashboard and mobile sheet after
Frappe upgrades because their markup can change.

## Docker deployment

The source lives in /opt/erpnext/newsis_sidebar on the VPS. From /opt/erpnext,
build a fresh image tag for each revision with the same ERPNext version as the
stack. The current build uses:

    docker build --build-arg ERP_VERSION=v16.64.0 -t newsis/erpnext:v16.64.0-portal1 newsis_sidebar

Set CUSTOM_IMAGE=newsis/erpnext and CUSTOM_TAG=v16.64.0-portal1 in the
Compose .env file. Keep the local image available on the server. Run
docker compose up -d --pull never with all required images present.
The configurator regenerates sites/apps.txt. Install newsis_sidebar once per
site with bench --site SITE install-app newsis_sidebar inside the backend.
Clear the site cache and refresh Desk after changes.

For a visual rollback, build the app with app_include_css set to an empty list,
then recreate services and clear the site cache. Keep the app importable as
long as it remains installed. Do not switch directly to a stock ERPNext image.
