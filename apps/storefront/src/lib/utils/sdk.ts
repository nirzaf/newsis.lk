import Medusa from "@medusajs/js-sdk"

const isBrowser = typeof window !== "undefined"
// Only the server may use the private Docker origin. Keep browser traffic same-origin.
const serverOrigin = import.meta.env.SSR && process.env.NEWSIS_SSR_MEDUSA_URL

export const sdk = new Medusa({
  baseUrl: isBrowser ? window.location.origin + "/commerce"
    : serverOrigin || import.meta.env.VITE_MEDUSA_BACKEND_URL || "http://localhost:9000",
  debug: false,
  publishableKey: import.meta.env.VITE_MEDUSA_PUBLISHABLE_KEY,
  auth: {
    type: "jwt",
    jwtTokenStorageKey: "medusa_auth_token",
    jwtTokenStorageMethod: isBrowser ? "local" : "memory",
  }
})
