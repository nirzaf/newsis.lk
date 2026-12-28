import { MedusaError } from "@medusajs/framework/utils"

// Per API process. Reject excess work before retaining another request body.
let active = 0
export async function withImageSlot<T>(work: () => Promise<T>): Promise<T> {
  if (active >= 2) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Image processing is busy. Retry this file shortly.")
  }
  active++
  try {
    return await work()
  } finally {
    active--
  }
}
