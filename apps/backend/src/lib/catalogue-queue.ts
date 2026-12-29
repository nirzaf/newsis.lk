import { randomUUID, createHash } from "node:crypto"
import { type Job, Queue, Worker } from "bullmq"
import { MedusaError } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"

const name = "newsis-catalogue"
const product = z.strictObject({
  code: z.string().min(1).max(140).optional(),
  revision: z.string().regex(/^[a-f0-9]{64}$/).optional(),
  title: z.string().trim().min(1).max(120),
  handle: z.string().max(110).regex(/^[a-z0-9]+(-[a-z0-9]+)*$/),
  description: z.string().max(20000), group: z.string().min(1).max(140),
  variants: z.array(z.strictObject({
    size: z.string().min(1).max(140), sku: z.string().min(1).max(140),
    price: z.string().regex(/^\d{1,9}(\.\d{1,2})?$/).refine(p => Number(p) > 0),
  })).min(1).max(100),
})
export const entry = z.strictObject({
  requestId: z.uuid(), id: z.string().regex(/^prod_[A-Za-z0-9]+$/).optional(),
  product: product.optional(), photo: z.string().min(4).max(13981016).optional(),
}).refine(({ id, product, photo }) => product
  ? (id ? !!product.code && !!product.revision : !product.code && !product.revision && !!photo)
  : !photo, "Check the product, revision and image.")

export type Entry = z.infer<typeof entry>
type Task = Entry & { actor: string; code?: string; fingerprint: string }
export const acknowledgement = z.strictObject({
  jobId: z.string().regex(/^[a-f0-9]{64}$/), lease: z.uuid(),
  result: z.union([
    z.strictObject({ error: z.string().max(300) }),
    z.strictObject({ code: z.string(), handle: z.string() }),
    z.strictObject({ sizes: z.array(z.string()), groups: z.array(z.string()), product: z.record(z.string(),z.unknown()).nullable() }),
    z.null(),
  ]),
})
type Ack = z.infer<typeof acknowledgement>
const hash = (data:string) => createHash("sha256").update(data).digest("hex")
const jobId = (actor:string, requestId:string) => hash(actor + "/" + requestId)
const connection = { url: process.env.REDIS_URL || "redis://redis:6379" }
let queue: Queue<Task> | undefined
let worker: Worker<Task> | undefined

function producer() {
  if (!queue) {
    queue = new Queue<Task>(name, { connection: { ...connection, maxRetriesPerRequest: 1 } })
    queue.on("error", () => console.warn("Catalogue queue unavailable"))
  }
  return queue
}

export async function submit(actor:string, input:Entry, code?:string) {
  const id = jobId(actor, input.requestId)
  const fingerprint = hash(JSON.stringify([actor, input, code]))
  // BullMQ prunes the entire completed set using the finishing job's limit.
  // A later load must not discard outstanding save receipts early.
  const retention = { age: 86400, count: 500 }
  await producer().add(input.product ? "save" : "load", { ...input, code, actor, fingerprint }, {
    jobId:id, attempts:5, backoff:{ type:"exponential",delay:3000 },
    removeOnComplete:retention, removeOnFail:{ age:86400, count:10 },
  })
  const stored = await producer().getJob(id)
  if (!stored || stored.data.fingerprint !== fingerprint)
    throw new MedusaError(MedusaError.Types.CONFLICT, "This request already contains different details.")
  // A lost wake-up is recovered by the worker's regular reconciliation.
  await fetch("http://qts-sync-bridge-1:3100/catalogue-changed", {
    method:"POST", signal:AbortSignal.timeout(1200), redirect:"error",
  }).catch(() => undefined)
  return { requestId:input.requestId }
}

export async function status(actor:string, requestId:string) {
  const job = await producer().getJob(jobId(actor,requestId))
  if (!job || job.data.actor !== actor) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Request not found.")
  const state = await job.getState()
  // The acknowledgement can arrive between reading the job and its state.
  if (state === "completed" && job.returnvalue) return job.returnvalue
  if (state === "failed") return { error: "Sync could not be confirmed. Check ERPNext before retrying." }
  return { pending:true }
}

async function complete(job: Job<Task>, lease:string, result:NonNullable<Ack["result"]>) {
  await job.moveToCompleted(result,lease,false)
  // Only discard the upload after an acknowledged, terminal result. Never
  // remove the image while another consumer might need it for a retry.
  if (job.data.photo) await job.updateData({...job.data,photo:undefined})
}

// Only the private ERP process can lease or acknowledge work. A crashed
// consumer releases its lock automatically. ERP records a receipt before ack.
export async function claim(check:(actor:string)=>Promise<void>) {
  if (!worker) {
    worker = new Worker<Task>(name, null, { connection, autorun:false, lockDuration:90000, maxStalledCount:3 })
    worker.on("error", () => console.warn("Catalogue consumer unavailable"))
    await worker.startStalledCheckTimer()
  }
  const lease = randomUUID()
  const job = await worker.getNextJob(lease, {block:false})
  if (!job) return null
  try {
    await check(job.data.actor)
  } catch (error) {
    if (!(error instanceof MedusaError) || error.type !== MedusaError.Types.FORBIDDEN) throw error
    await complete(job,lease,{error:"Catalogue access was revoked."})
    return null
  }
  if (Date.now() - job.timestamp > 86400000) {
    await complete(job,lease,{error:"Request expired. Review current product details before trying again."})
    return null
  }
  return { jobId:job.id, lease, task:job.data }
}

export async function acknowledge({jobId, lease, result}:Ack) {
  const job = await producer().getJob(jobId)
  if (!job) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Request not found.")
  if (result === null) await job.moveToFailed(new Error("ERP temporarily unavailable"),lease,false)
  else await complete(job,lease,result)
}
