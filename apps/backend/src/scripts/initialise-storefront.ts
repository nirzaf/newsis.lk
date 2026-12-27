import { Modules } from "@medusajs/framework/utils"
import type { ExecArgs } from "@medusajs/framework/types"
import { service, writeLock } from "../lib/centre"

// Operator CLI only. Never grant access on login, invite acceptance or first HTTP request.
export default async function initialise({container}:ExecArgs) {
  await container.resolve(Modules.LOCKING).execute(writeLock,async()=>{
    const centre=service(container)
    if ((await centre.listStorefrontAccesses({}, {take:1})).length) return
    const users=await container.resolve(Modules.USER).listUsers({}, {select:["id"],take:2})
    if (users.length!==1) throw Error("Initialisation requires exactly one existing Medusa administrator.")
    await centre.createStorefrontAccesses({
      revision:1,actor:"operator",subject:users[0].id,role:"admin",previous:"none",
    })
  })
}
