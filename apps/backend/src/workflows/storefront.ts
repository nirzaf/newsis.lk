import { createStep, createWorkflow, StepResponse, WorkflowResponse } from "@medusajs/framework/workflows-sdk"
import { MedusaError, Modules } from "@medusajs/framework/utils"
import type { MedusaContainer } from "@medusajs/framework/types"
import { authorize, listAccess, readVersion, service, verifyPublication, writeLock } from "../lib/centre"
import { effective } from "../centre/schedule"
import { defaultDocument, type Document } from "../centre/types"
import type { Change, Grant } from "../centre/schema"
import { assertMedia } from "../lib/centre-media-library"

const conflict = () => new MedusaError(MedusaError.Types.CONFLICT,"Another user saved first. Reload the Storefront Centre to review their changes.")
const invalid = (message:string) => new MedusaError(MedusaError.Types.INVALID_DATA,message)
const json = (doc:Document) => doc as unknown as Record<string,unknown>

export async function revise(scope:MedusaContainer, actor:string, input:Change) {
  return scope.resolve(Modules.LOCKING).execute(writeLock, async () => {
    const {action,revision,reason,document,target,when} = input
    await authorize(scope,actor,action==="save" || action==="rollback" ? "edit" : "publish")
    const now = Date.now()
    const state=effective(await readVersion(scope),now)
    if(state.revision!==revision) throw conflict()
    let {draft,live,scheduled,scheduledAt}=state
    if(action==="rollback") {
      if(target===undefined || target>=revision) throw invalid("Choose an earlier revision.")
      draft=(await readVersion(scope,target)).draft
    } else if(action==="cancel") {
      if(!scheduled) throw invalid("There is no pending publication.")
      scheduled=null
      scheduledAt=undefined
    } else if(action==="unpublish") {
      live=defaultDocument()
      scheduled=null
      scheduledAt=undefined
    } else {
      if(!document) throw invalid("Storefront content is required.")
      draft=document
      if(action!=="save") {
        if(scheduled) throw invalid("Cancel the existing scheduled publication before replacing it.")
        if(action==="schedule" && (!when || Date.parse(when)<=now)) throw invalid("Choose a future publication time.")
        await verifyPublication(scope,draft,action==="schedule" ? Date.parse(when!) : now)
        if(action==="schedule") {scheduled=draft;scheduledAt=when}
        else live=draft
      }
    }
    if(["save","publish","schedule","rollback"].includes(action)) await assertMedia(scope,draft)
    // The unique revision index also protects against an expired lock. No updates
    // or deletes of old snapshots, so a retry can never overwrite newer content.
    const record=await service(scope).createStorefrontRevisions({
      revision:revision+1,actor,action,reason:reason || (action==="rollback" ? "Restored draft from revision "+target : ""),
      draft:json(draft),live:json(live),scheduled:scheduled ? json(scheduled) : null,
      scheduled_at:scheduledAt ? new Date(scheduledAt) : null,
    })
    return record.revision
  },{timeout:15})
}

const revisionStep = createStep("save-storefront-revision",async ({actor,change}:{actor:string;change:Change},{container})=>
  new StepResponse(await revise(container,actor,change)))
export const updateStorefront = createWorkflow("update-newsis-storefront", (input:{actor:string;change:Change}) =>
  new WorkflowResponse(revisionStep(input)))

export async function assignAccess(scope:MedusaContainer,actor:string,input:Grant) {
  return scope.resolve(Modules.LOCKING).execute(writeLock,async()=>{
    await authorize(scope,actor,"admin")
    if(actor===input.subject) throw invalid("Another administrator must change your own access.")
    const current=await listAccess(scope)
    if(current.revision!==input.revision) throw conflict()
    const target=current.users.find(user=>user.id===input.subject)
    if(!target) throw invalid("Choose an existing Medusa user.")
    if(target.role===input.role) throw invalid("This user already has that access.")
    await service(scope).createStorefrontAccesses({revision:current.revision+1,actor,subject:target.id,previous:target.role,role:input.role})
    return current.revision+1
  })
}
const accessStep = createStep("assign-storefront-role",async ({actor,grant}:{actor:string;grant:Grant},{container})=>
  new StepResponse(await assignAccess(container,actor,grant)))
export const updateAccess = createWorkflow("update-newsis-storefront-access",(input:{actor:string;grant:Grant})=>
  new WorkflowResponse(accessStep(input)))
