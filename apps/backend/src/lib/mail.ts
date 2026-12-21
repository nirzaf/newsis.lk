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

function escape(value: string) {
  return value.replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;")
}

export function render(subject: string, message: string, url: string, label: string) {
  const text = message + "\n\n" + label + ": " + url + "\n\nNewsis · Sri Lanka\ninfo@newsis.lk"
  const html = `<div style="font:16px/1.6 Arial;color:#342a21;max-width:580px;margin:auto;padding:24px;border-top:4px solid #a26d25">
    <strong style="color:#926427;font:28px Georgia">Newsis</strong>
    <h2 style="font:24px Georgia">${escape(subject)}</h2>
    <p>${escape(message).replaceAll("\n","<br>")}</p>
    <p><a style="display:inline-block;padding:12px 20px;background:#352d25;color:white;text-decoration:none" href="${escape(url)}">${escape(label)}</a></p>
    <small>Newsis · Sri Lanka · <a href="mailto:info@newsis.lk">info@newsis.lk</a></small></div>`
  return {subject, text, html}
}
