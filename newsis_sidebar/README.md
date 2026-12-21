# NEWSIS sidebar

Frappe 16 Desk styling and login-host enforcement. See [ERPNext access](../ERPNext.md#access-and-service-status) before deploying. The stylesheet uses native SVGs and the existing
buttons, labels and permissions. Setup icons use named colors. Other workspace
rows inherit a six-color palette. Check the desktop dock, Home dashboard and mobile sheet after
Frappe upgrades because their markup can change.

## Workspace tiles

The NEWSIS launcher appears above the native editor on public ERPNext Desk workspaces.
Home opens on **Modules**. Other workspaces show their own sidebar links first.
Select the module name for shortcuts, open a group to see its links, or use the
chevron to hide the tiles. The original sidebar and dashboard remain available.
The launcher uses the current user's dock order and rendered sidebar links.
Private workspaces, edit mode, lists, forms and the separate staff portal stay unchanged.

For a browser regression check, open an isolated Desk Home with Setup, the
Organization group and Stock available. From the repository root run
`playwright-cli -s=newsistiles run-code --filename=newsis_sidebar/tests/workspace-tiles.js`.
Also check hidden modules and long labels on mobile after Frappe upgrades.

## Docker deployment

The source lives in /opt/erpnext/newsis_sidebar on the VPS. From /opt/erpnext,
build a fresh image tag for each revision with the same ERPNext version as the
stack. The current build uses:

    docker build --build-arg ERP_VERSION=v16.64.0 -t newsis/erpnext:v16.64.0-hrms3-tiles1 newsis_sidebar

Set CUSTOM_IMAGE=newsis/erpnext and CUSTOM_TAG=v16.64.0-hrms3-tiles1 in the
Compose .env file. Keep the local image available on the server. Run
docker compose up -d --pull never with all required images present.
The configurator regenerates sites/apps.txt. Install newsis_sidebar once per
site with bench --site SITE install-app newsis_sidebar inside the backend.
The image also includes Frappe HR v16.61.0. Back up the database and files before installation. In maintenance mode with workers paused and the new app list in place, run the following from the repository root against the updated backend, replacing SITE with the site name.

    docker compose exec -T backend bench --site SITE install-app hrms
    docker compose exec -T backend env/bin/python - SITE < deploy/erpnext/configure_hrms.py

Verify the installed apps, restart all web and background services on the same image, clear the site cache and exit maintenance mode. The defaults script checks the company and currency and can be run again. Rolling back to an image without HRMS requires restoring the compatible pre-install site backup.

For a rollback of the launcher, use the previous custom image tag
`v16.64.0-hrms3`, recreate the application services and clear the site cache. Keep the app importable as
long as it remains installed. Do not switch directly to a stock ERPNext image.
