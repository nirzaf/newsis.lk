// Runs the test shop and a built storefront together, for browser checks: node tests/seo/serve.mjs [port]
import { startMockStore } from "./mock-store.mjs"

const { port } = await startMockStore(9100)
process.env.VITE_MEDUSA_BACKEND_URL = "http://127.0.0.1:" + port
// The container image sets PORT for production, so it is not a default here.
process.env.PORT = process.argv[2] || "5190"
process.chdir(new URL("../..", import.meta.url).pathname)
await import("../../server.mjs")
console.log("Test shop on http://127.0.0.1:" + process.env.PORT)
