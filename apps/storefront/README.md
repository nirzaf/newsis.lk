# Newsis storefront

Adapted from [Modern DTC Starter](https://github.com/medusajs/modern-dtc-starter/tree/1d7a91f72443b3471010c4eed138d937aac5cb18).

Copy .env.example to .env.local here. Set VITE_MEDUSA_PUBLISHABLE_KEY to the publishable key for the sales channel serving Sri Lanka. VITE variables are visible to browsers. Never supply an admin token. The default API is production, so use a test backend for order tests.

`pnpm test` checks the rules for metadata and lists. `pnpm test:seo` starts a built shop with a test catalogue and checks what crawlers receive. See [Search and AI discovery](../../docs/seo/README.md) for the build settings and the browser check.

See [workspace commands](../../README.md). Rebuild when changing the public configuration. The production server uses ../../public for shared Newsis assets via the Compose mount. Keep that directory alongside the application.
