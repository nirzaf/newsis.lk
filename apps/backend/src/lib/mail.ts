import { createHash, randomUUID } from "node:crypto"

export const sender = "mail@newsis.lk"

export function digest(value: string) {
  return createHash("sha256").update(value).digest("hex")
}

export async function submit(to: string, content: object, key: string = randomUUID()) {
  if (!process.env.NEWSIS_MAIL_TOKEN) throw Error("Mail not configured")
  const response = await fetch("http://newsis-mail:8080/send", {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(25000),
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + process.env.NEWSIS_MAIL_TOKEN },
    body: JSON.stringify({to, key, content})
  })
  if (!response.ok) throw Error("Newsis mail relay failed: " + response.status)
  const receipt = await response.json() as { id: string }
  if (!receipt.id) throw Error("Missing email receipt")
  return receipt
}
