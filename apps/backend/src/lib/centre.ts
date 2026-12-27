import type { AuthenticatedMedusaRequest } from "@medusajs/framework/http"
import type { MedusaContainer } from "@medusajs/framework/types"
import { MedusaError, Modules } from "@medusajs/framework/utils"
import type StorefrontService from "../modules/storefront/service"
import { STOREFRONT } from "../modules/storefront"
import { effective, initial, published, type Version } from "../centre/schedule"
import { type AdminState, type Document, type Role, type Snapshot } from "../centre/types"
import { publicationProblem } from "../centre/schema"
import { enrichOffers } from "./centre-deals"

export const service = (scope:MedusaContainer) => scope.resolve<StorefrontService>(STOREFRONT)
export const writeLock = "newsis-storefront-revision"
const denied = () => new MedusaError(MedusaError.Types.FORBIDDEN,"You do not have access to this Storefront action.")
export type Permission = "view" | "edit" | "publish" | "admin"
const roles: Record<Role,Permission[]> = {
  admin:["view","edit","publish","admin"],manager:["view","edit","publish"],editor:["view","edit"],viewer:["view"],
}

export async function authorize(scope:MedusaContainer, actor:string, permission:Permission) {
  const [row] = await service(scope).listStorefrontAccesses({subject:actor},{order:{revision:"DESC"},take:1})
  const role = row?.role as Role
  if (!role || !Object.prototype.hasOwnProperty.call(roles,role) || !roles[role].includes(permission)) throw denied()
  return {actor,role}
}

export async function access(req:AuthenticatedMedusaRequest, permission:Permission) {
  const auth = req.auth_context
  if (auth?.actor_type!=="user" || !auth.actor_id) throw denied()
  return authorize(req.scope,auth.actor_id,permission)
}

export async function readVersion(scope:MedusaContainer, revision?:number):Promise<Version> {
  if (revision===0) return initial()
  const [row] = await service(scope).listStorefrontRevisions(
    revision===undefined ? {} : {revision}, {take:1,order:{revision:"DESC"}})
  if (!row && revision!==undefined) throw new MedusaError(MedusaError.Types.NOT_FOUND,"Revision not found.")
  if (!row) return initial()
  return {
    revision:row.revision, draft:row.draft as unknown as Document, live:row.live as unknown as Document,
    scheduled:row.scheduled as unknown as Document|null, scheduledAt:row.scheduled_at?.toISOString(),
  }
}

export async function readState(scope:MedusaContainer, role:Role="viewer"):Promise<AdminState & {scheduled:Document|null}> {
  const version = await readVersion(scope)
  const now = Date.now()
  const history = version.revision ? await service(scope).listStorefrontRevisions({revision:{$lte:version.revision}}, {
    select:["revision","created_at","actor","action","reason"],order:{revision:"DESC"},take:100,
  }) : []
  return {...effective(version,now), now,role,
    history:history.map(({revision,created_at,actor,action,reason})=>({revision,actor,action,reason,createdAt:created_at.toISOString()}))}
}

export async function verifyPublication(scope:MedusaContainer, doc:Document, now:number) {
  const problem=publicationProblem(doc)
  if (problem) throw new MedusaError(MedusaError.Types.INVALID_DATA,problem)
  await enrichOffers(scope,doc.offers,now,true)
}

export async function publicSnapshot(scope:MedusaContainer, version:Version, now:number):Promise<Snapshot> {
  const snapshot = published(version,now)
  const doc=snapshot.document
  if (doc.offers.length) doc.offers=await enrichOffers(scope,doc.offers,now,false)
  // Coupons only appear if the corresponding active promotion is also public.
  doc.announcements=doc.announcements.filter(a=>!a.coupon || doc.offers.some(o=>o.deal && o.deal.code===a.coupon && !o.deal.automatic))
  return snapshot
}

export async function listAccess(scope:MedusaContainer) {
  const [users,changes] = await Promise.all([
    scope.resolve(Modules.USER).listUsers({}, {select:["id","first_name","last_name","email"],order:{created_at:"ASC"},take:null}),
    service(scope).listStorefrontAccesses({}, {order:{revision:"DESC"},take:null}),
  ])
  return {revision:changes[0]?.revision||0, users:users.map(u=>({id:u.id,
    name:[u.first_name,u.last_name].filter(Boolean).join(" ") || u.email,
    role:changes.find(row=>row.subject===u.id)?.role || "none"})),
    changes:changes.slice(0,30).map(({revision,actor,subject,previous,role,created_at})=>
      ({revision,actor,subject,previous,role,createdAt:created_at.toISOString()}))}
}
