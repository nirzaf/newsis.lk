import type { MedusaContainer } from "@medusajs/framework/types"
import { MedusaError, Modules } from "@medusajs/framework/utils"
import { createStep, createWorkflow, StepResponse, WorkflowResponse } from "@medusajs/framework/workflows-sdk"
import type { z } from "@medusajs/framework/zod"
import { CENTRE_MEDIA } from "../modules/centre-media"
import type CentreMediaService from "../modules/centre-media/service"
import { authorize, writeLock } from "./centre"
import { imageDefaults, imageOptionsSchema, imageSettingsBody, type ImageOptions } from "./image-options"

export type ImageSettings = z.infer<typeof imageSettingsBody>
const media = (scope: MedusaContainer) => scope.resolve<CentreMediaService>(CENTRE_MEDIA)

export async function readImageSettings(scope: MedusaContainer): Promise<ImageSettings> {
  const [row] = await media(scope).listCentreImageSettings({}, {
    select: ["revision", "options"], order: { revision: "DESC" }, take: 1,
  })
  if (!row) return { revision: 0, options: { ...imageDefaults } }
  return { revision: row.revision, options: imageOptionsSchema.parse(row.options) }
}

export async function getImageOptions(scope: MedusaContainer): Promise<ImageOptions> {
  return (await readImageSettings(scope)).options
}

type Input = { actor: string, settings: ImageSettings }

const saveSettings = createStep("save-centre-image-settings", async ({ actor, settings }: Input, { container }) => {
  // Serialize with role changes and check access again after waiting for the lock.
  const saved = await container.resolve(Modules.LOCKING).execute(writeLock, async () => {
    await authorize(container, actor, "admin")
    const { revision, options } = imageSettingsBody.parse(settings)
    const current = await readImageSettings(container)
    if (current.revision !== revision) {
      throw new MedusaError(MedusaError.Types.CONFLICT, "Image settings changed. Reload before saving.")
    }
    const next = { revision: revision + 1, options }
    await media(container).createCentreImageSettings({ ...next, actor })
    return next
  })
  return new StepResponse(saved)
})

export const updateImageSettings = createWorkflow("update-centre-image-settings", function (input: Input) {
  return new WorkflowResponse(saveSettings(input))
})
