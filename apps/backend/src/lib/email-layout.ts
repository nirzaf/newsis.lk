// Keep the two MIME parts in sync. Only this module produces HTML.
export type Row = [label: string, value: string]
export type Email = {
  subject: string
  section: string
  title: string
  intro: string
  next: string
  action?: { label: string; url: string; fallback?: boolean }
  greeting?: string
  code?: string
  facts?: Row[]
  items?: Row[]
  more?: string
  totals?: Row[]
  support?: string
}

function escape(value: string) {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;").replaceAll("'", "&#39;")
}

const font = "font-family:Arial,Helvetica,sans-serif"
const eyebrow = "font-size:12px;font-weight:bold;letter-spacing:1.5px;text-transform:uppercase"
const table = 'role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"'

function rows(values: Row[] = [], kind: "facts" | "items" | "totals" = "facts") {
  return values.map(([key, value], i) => {
    const main = kind === "totals" && i === values.length - 1
    const style = `vertical-align:top;padding:8px 0;overflow-wrap:anywhere;word-break:break-word;${
      main ? "border-top:1px solid #a6c4b9;color:#064e42;font-weight:bold;font-size:17px" : ""}`
    return `<tr><td width="${kind === "facts" ? 40 : 55}%" style="${style}">${escape(key)}</td><td align="right" style="${style};padding-left:10px;font-weight:bold">${escape(value)}</td></tr>`
  }).join("")
}

export function render(mail: Email) {
  const { subject, section, title, intro, greeting, code, next, action, facts, items, more, totals } = mail
  const support = mail.support || "mailto:info@newsis.lk"
  const list = (values?: Row[]) => values?.map(([k, v]) => `${k}: ${v}`).join("\n")
  const text = [
    `NEWSIS · ${section}`, title, greeting, intro, code, list(facts),
    items?.length && `Current order items\n${list(items)}`, more, list(totals),
    next, action && `${action.label}: ${action.url}`, "NEWSIS · Sri Lanka\nNeed help? info@newsis.lk",
  ].filter(Boolean).join("\n\n")
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escape(subject)}</title>
<style>@media only screen and (max-width:520px){.pad{padding:20px 16px!important}.outer{padding:8px!important}h1{font-size:27px!important}}</style>
</head><body style="margin:0;background:#f3f5f2;color:#20332e;${font}">
<div style="display:none;max-height:0;overflow:hidden;mso-hide:all">${escape(intro)}</div>
<table ${table} bgcolor="#f3f5f2"><tr><td class="outer" align="center" style="padding:28px 12px">
<table ${table} bgcolor="#ffffff" style="max-width:600px;${font};text-align:left;color:#20332e;font-size:15px;line-height:1.55;border:1px solid #dce5df">
<tr><td class="pad" bgcolor="#004f43" style="padding:22px 32px;border-bottom:3px solid #c79a54">
<table ${table}><tr><td style="font-size:22px;font-weight:bold;color:#ffffff;letter-spacing:2px">NEWSIS</td>
<td align="right" style="color:#e5f3ea;font-size:13px">${escape(section)}</td></tr></table></td></tr>
<tr><td class="pad" style="padding:28px 32px;word-break:break-word;overflow-wrap:anywhere">
<h1 style="font:normal 32px/1.2 Georgia,serif;color:#143f35;margin:0 0 16px">${escape(title)}</h1>
${greeting ? `<p style="margin:0 0 6px">${escape(greeting)}</p>` : ""}
<p style="margin:0 0 20px">${escape(intro)}</p>
${code ? `<div style="background:#edf6f1;padding:16px;text-align:center;color:#004f43;font:bold 28px monospace;letter-spacing:4px">${escape(code)}</div>` : ""}
${facts?.length ? `<table ${table} bgcolor="#edf6f1" style="font-size:14px;color:#25493f"><tr><td style="padding:6px 14px"><table ${table} style="font-size:14px;color:#25493f">${rows(facts)}</table></td></tr></table>` : ""}
${items?.length ? `<h2 style="margin:24px 0 4px;color:#47665d;${eyebrow}">Current order items</h2>
<table ${table} style="font-size:14px;border-bottom:1px solid #dce5df">${rows(items, "items")}</table>` : ""}
${more ? `<p style="color:#546660;font-size:13px">${escape(more)}</p>` : ""}
${totals?.length ? `<table ${table} style="font-size:14px;margin-top:6px">${rows(totals, "totals")}</table>` : ""}
<p style="color:#43564f;margin:20px 0 0">${escape(next)}</p>
${action ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin-top:20px"><tr><td bgcolor="#005b4b" style="border-radius:6px;mso-padding-alt:13px 22px">
<a style="display:inline-block;padding:13px 22px;font-size:15px;font-weight:bold;color:#fff;text-decoration:none" href="${escape(action.url)}">${escape(action.label)}</a></td></tr></table>
${action.fallback ? `<p style="margin:16px 0 0;color:#50645d;font-size:13px">If the button doesn’t work, copy this private link into your browser.</p><div style="word-break:break-all;font-size:12px;color:#436259">${escape(action.url)}</div>` : ""}` : ""}
</td></tr>
<tr><td class="pad" style="padding:18px 32px;border-top:1px solid #dce5df;color:#536660;font-size:13px">
Need help? <a href="${escape(support)}" style="color:#005b4b">info@newsis.lk</a><br>NEWSIS · Sri Lanka</td></tr>
</table></td></tr></table></body></html>`
  return { subject, text, html }
}
