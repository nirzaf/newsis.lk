import { nativeImageUploadRoutes } from "../lib/native-image-uploads"
import { changeSchema, grantSchema, previewSchema } from "../centre/schema"
import { mediaRoutes } from "../lib/centre-media"
import { dealRoutes } from "../lib/centre-deals"
import { socialRoutes } from "../lib/social-posting"
import { requireOrderOwner } from "../lib/order-owner"
import { requestSmsBody } from "../lib/order-sms"
import { authenticate, validateAndTransformBody, defineMiddlewares, type MedusaNextFunction, type MedusaRequest, type MedusaResponse } from "@medusajs/framework/http"
import { Modules } from "@medusajs/framework/utils"
import { begin, emit, enabled, route, requestTrace } from "../lib/telemetry"

function observe(req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) {
  const span = begin(req.get("traceparent"))
  const service = req.originalUrl.startsWith("/admin/") ? "admin" : "medusa"
  const operation = route(req.originalUrl, "api")
  res.once("finish", () => emit(service, operation, res.statusCode, 0, span))
  if (span) requestTrace.run(span.context, next)
  else next()
}

// Emailpass looks up its identifier exactly. Resolve the original spelling for
// registered customers only. Guest orders never establish a login.
function customerEmail(field: "email" | "identifier") {
  return async (req: MedusaRequest, _res: MedusaResponse, next: MedusaNextFunction) => {
    const body = req.body as Record<string, unknown> | undefined
    const raw = body?.[field]
    if (!body || typeof raw !== "string" || !raw.trim() || raw.length > 320) return next()

    const email = raw.trim()
    // Match literally, including addresses containing SQL pattern characters.
    const customers = await req.scope.resolve(Modules.CUSTOMER).listCustomers(
      { has_account: true, email: { $ilike: email.replace(/[\\%_]/g, "\\$&") } },
      { select: ["email"], take: 2 },
    )
    // Never guess between two accounts whose addresses differ only in case.
    const stored = customers.length === 1 ? customers[0].email : undefined
    const identifier = stored && stored.toLowerCase() === email.toLowerCase() ? stored : email
    body[field] = identifier
    const validated = req.validatedBody as Record<string, unknown> | undefined
    if (validated) validated[field] = identifier
    return next()
  }
}

export default defineMiddlewares({
  routes: [
    ...["/admin/storefront", "/admin/storefront/*"].map(matcher => ({
      matcher, middlewares: [
        authenticate("user", ["session","bearer"]),
        (_req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) => {
          res.setHeader("Cache-Control", "private, no-store")
          res.setHeader("X-Robots-Tag", "noindex, nofollow")
          next()
        },
      ],
    })),
    { matcher: "/admin/storefront/catalogue", methods: ["POST"], bodyParser: { sizeLimit: "15mb" } },
    { matcher: "/admin/storefront", method: "POST", middlewares: [validateAndTransformBody(changeSchema)] },
    { matcher: "/admin/storefront/preview", method: "POST", middlewares: [validateAndTransformBody(previewSchema)] },
    { matcher: "/admin/storefront/access", method: "POST", middlewares: [validateAndTransformBody(grantSchema)] },
    ...mediaRoutes,
    ...nativeImageUploadRoutes,
    ...dealRoutes,
    ...socialRoutes,
    ...(enabled ? ["/store/*", "/admin/*", "/auth/*", "/hooks/*"].map(
      matcher => ({ matcher, middlewares: [observe] })) : []),
    {
      matcher: "/store/orders/:id",
      method: "GET",
      middlewares: [
        authenticate("customer", ["session", "bearer"], { allowUnauthenticated: true, requireMfa: true }),
        requireOrderOwner,
      ],
    },
    {
      matcher: "/admin/orders/:id/confirmation-sms",
      middlewares: [authenticate("user", ["session", "bearer"])],
    },
    {
      matcher: "/admin/orders/:id/confirmation-sms",
      method: "POST",
      middlewares: [validateAndTransformBody(requestSmsBody)],
    },
    { matcher: "/auth/customer/emailpass", method: "POST", middlewares: [customerEmail("email")] },
    { matcher: "/auth/customer/emailpass/register", method: "POST", middlewares: [customerEmail("email")] },
    { matcher: "/auth/customer/emailpass/reset-password", method: "POST", middlewares: [customerEmail("identifier")] },
  ],
})
