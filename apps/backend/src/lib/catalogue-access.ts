import type { MedusaContainer } from "@medusajs/framework/types"
import { MedusaError, Modules } from "@medusajs/framework/utils"
import { authorize, service } from "./centre"

// Only the operator-provisioned administrator, while still active and authorised.
export async function catalogueAccess(scope:MedusaContainer, actor:string) {
  await authorize(scope,actor,"admin")
  const [initial] = await service(scope).listStorefrontAccesses({revision:1},{take:1})
  const [user] = await scope.resolve(Modules.USER).listUsers({id:actor},{select:["id"],take:1})
  if (!user || initial?.subject !== actor || initial.actor !== "operator" || initial.role !== "admin")
    throw new MedusaError(MedusaError.Types.FORBIDDEN,"Automatic catalogue access is unavailable for this account.")
}
