import { z } from "@medusajs/framework/zod"

export const imageOptionsSchema = z.strictObject({
  maxInputBytes: z.number().int().min(1_000_000).max(25_000_000),
  maxOutputBytes: z.number().int().min(50_000).max(1_000_000),
  quality: z.number().int().min(40).max(95),
  minQuality: z.number().int().min(40).max(95),
  maxDimension: z.number().int().min(320).max(2400),
  format: z.enum(["webp", "avif"]),
}).refine(o => o.minQuality <= o.quality, "Minimum quality must not exceed initial quality.")

export type ImageOptions = z.infer<typeof imageOptionsSchema>
export const imageDefaults: ImageOptions = {
  maxInputBytes: 25_000_000,
  maxOutputBytes: 1_000_000,
  quality: 90,
  minQuality: 65,
  maxDimension: 2400,
  format: "webp",
}

export const imageSettingsBody = z.strictObject({
  revision: z.number().int().nonnegative(),
  options: imageOptionsSchema,
})
