# Storefront server rendering

These operator-managed overlays give the server-side Medusa SDK a private route
to the API. Browser calls continue through the existing storefront proxy.
No new ports are published. Only the storefront and Medusa app should join.

Create the internal Docker bridge with `docker network create --internal newsis-catalog`.
Install backend.yaml in the Medusa project and storefront.yaml in the shop
project as catalog.yaml. Append each to the existing COMPOSE_FILE chain and
validate both with `docker compose config --quiet`. Attach the API with the
newsis-catalog-api alias before recreating the storefront. Verify /health
from the private network and check fresh server-rendered product pages.

To revert, first remove the storefront overlay from its chain and recreate
the storefront with the same image. It will use the configured public API.
Then remove the backend overlay and detach the API from this bridge.
Leave unrelated networks and release overrides in place.
