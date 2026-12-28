import { imageSettingsBody } from "./image-options"
import { validateAndTransformBody, type MedusaNextFunction, type MedusaRequest, type MedusaResponse, type MiddlewareRoute } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"
import { mediaLimits } from "./centre-media-types"

const label = z.string().trim().regex(/^[^<>\u0000-\u001f\u007f]*$/, "Enter plain text.")
const name = label.min(1).max(180)
const focal = z.number().int().min(0).max(100)
const revision = z.number().int().positive()
const coordinate = z.number().int().min(0).max(2400)
export const mediaUploadQuery = z.strictObject({ requestId: z.uuid().optional(), name: name.regex(/^[^/\\]+$/) })
export const mediaListQuery = z.strictObject({
  q: z.string().trim().max(180).default(""),
  source: z.enum(["all", "upload", "storefront", "product"]).default("all"),
  kind: z.enum(["all", "image", "video"]).default("all"),
  offset: z.coerce.number().int().min(0).max(1000000).default(0),
  limit: z.coerce.number().int().positive().max(60).default(18),
})
export const mediaDeleteQuery = z.strictObject({ revision: z.coerce.number().int().positive() })
export const mediaEditBody = z.strictObject({
  revision, name, alt: label.max(220), focalX: focal, focalY: focal,
  crop: z.strictObject({ left: coordinate, top: coordinate, width: coordinate.min(1), height: coordinate.min(1) }).optional(),
  posterTime: z.number().min(0).max(mediaLimits.seconds).optional(),
}).refine(data => !data.crop || data.posterTime === undefined, "Choose a crop or a video frame.")

export type MediaEditBody = z.infer<typeof mediaEditBody>
export type MediaListQuery = z.infer<typeof mediaListQuery>
export function mediaQuery<T>(schema: z.ZodType<T>, raw: unknown): T {
  const parsed = schema.safeParse(raw)
  if (!parsed.success) throw new MedusaError(MedusaError.Types.INVALID_DATA, "Check the media request parameters.")
  return parsed.data
}

// The native DELETE endpoint otherwise lets users skip library permissions and usage checks.
export function guardCentreFile(req: MedusaRequest, _res: MedusaResponse, next: MedusaNextFunction) {
  const key = req.params.id || decodeURIComponent(req.path)
  if (/-newsis-centre-sfa_[a-f0-9]{32}-/i.test(key)) {
    return next(new MedusaError(MedusaError.Types.FORBIDDEN, "Manage this file in the Storefront Media Library."))
  }
  next()
}

export const mediaRoutes: MiddlewareRoute[] = [
  { matcher: "/admin/storefront/image-settings", methods: ["POST"], middlewares: [validateAndTransformBody(imageSettingsBody)] },
  { matcher: "/admin/storefront/media", methods: ["POST"], bodyParser: false },
  { matcher: "/admin/storefront/media/:id", methods: ["POST"], middlewares: [validateAndTransformBody(mediaEditBody)] },
  { matcher: "/admin/uploads/:id", methods: ["DELETE"], middlewares: [guardCentreFile] },
]
