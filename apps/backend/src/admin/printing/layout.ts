import logo from "./wordmark.png?inline"
import { money, type PrintData } from "./order"
import { scale, type Page } from "./paper"

const company = "NEWSIS Ceylon Herbal (Pvt) Ltd"
const address = "No. 406/2 A, Batugoda, Kandy, Sri Lanka"
const phone = "+94 76 792 9085"
type Context = CanvasRenderingContext2D
type Label = Extract<PrintData, { kind: "label" }>
type Slip = Exclude<PrintData, Label>

// Coordinates and type sizes are in millimetres, independent of screen DPI.
function page(width: number, height: number, draw: (ctx: Context) => void): Page {
  const canvas = document.createElement("canvas")
  canvas.width = width * scale
  canvas.height = height * scale
  const ctx = canvas.getContext("2d")!
  ctx.scale(scale, scale)
  ctx.fillStyle = "white"
  ctx.fillRect(0, 0, width, height)
  ctx.fillStyle = "#111"
  ctx.textBaseline = "middle"
  draw(ctx)
  const image = canvas.toDataURL("image/jpeg", 0.97)
  canvas.width = 0
  if (!image.startsWith("data:image/jpeg")) throw Error("Could not render the print preview.")
  return { width, height, image }
}

function text(ctx: Context, value: string, x: number, y: number, size: number, bold = false,
  align: CanvasTextAlign = "left", width?: number) {
  ctx.font = (bold ? "bold " : "") + size + "px Arial, sans-serif"
  ctx.textAlign = align
  if (width && ctx.measureText(value).width > width * 1.4) throw Error("Text is too long to print safely.")
  ctx.fillText(value, x, y, width)
}

function wrap(ctx: Context, value: string, width: number, size: number, bold = false) {
  ctx.font = (bold ? "bold " : "") + size + "px Arial, sans-serif"
  const rows: string[] = []
  let line = ""
  for (const word of value.trim().split(/\s+/)) {
    const next = line ? line + " " + word : word
    if (ctx.measureText(next).width <= width) {
      line = next
      continue
    }
    if (line) rows.push(line)
    if (ctx.measureText(word).width > width) throw Error("A name or address is too long. Check the order details.")
    line = word
  }
  if (line) rows.push(line)
  return rows
}

// Numeric Code 39. Each symbol contains nine alternating bars and spaces.
// The asterisks frame the order number and are not part of the scanned value.
function barcode(ctx: Context, digits: string) {
  const masks = [0x034, 0x121, 0x061, 0x160, 0x031, 0x130, 0x070, 0x025, 0x124, 0x064]
  const symbols = [0x094, ...[...digits].map(c => masks[Number(c)]), 0x094]
  const modules = symbols.length * 16 - 1
  const unit = Math.min(0.6, Math.floor(84 * scale / modules) / scale)
  if (unit < 0.3) throw Error("The order number is too long for the parcel barcode.")
  let x = (100 - modules * unit) / 2
  for (const symbol of symbols) {
    for (let i = 8; i >= 0; i--) {
      const width = unit * (symbol & (1 << i) ? 3 : 1)
      if (i % 2 === 0) ctx.fillRect(x, 111, width, 13)
      x += width
    }
    x += unit
  }
}

function brand(ctx: Context, mark: HTMLImageElement, margin: number, width: number) {
  // The storefront mark is white on transparent. Use its alpha as an ink mask.
  const ink = document.createElement("canvas")
  ink.width = mark.naturalWidth
  ink.height = mark.naturalHeight
  const source = ink.getContext("2d")!
  source.drawImage(mark, 0, 0)
  source.globalCompositeOperation = "source-in"
  source.fillRect(0, 0, ink.width, ink.height)
  ctx.drawImage(ink, margin, margin, width, width * ink.height / ink.width)
}

function label(ctx: Context, data: Label, mark: HTMLImageElement, index: number) {
  brand(ctx, mark, 6, 30)
  text(ctx, "ORDER #" + data.number, 94, 9.6, 5.2, true, "right", 55)
  ctx.fillRect(6, 17, 88, 0.6)
  text(ctx, "SHIP TO", 6, 23, 3.3, true)
  text(ctx, `Parcel ${index + 1} of ${data.parcels}`, 94, 23, 3.6, true, "right")
  const { name, phone: mobile, addressLines } = data.recipient
  const names = wrap(ctx, name, 88, 5.2, true)
  const lines = addressLines.flatMap(s => wrap(ctx, s, 88, 4.3))
  if (names.length * 6.6 + lines.length * 5.7 > 44) {
    throw Error("The address doesn't fit the label. Review the shipping address before printing.")
  }
  let y = 31
  for (const s of names) { text(ctx, s, 6, y, 5.2, true); y += 6.6 }
  for (const s of lines) { text(ctx, s, 6, y, 4.3); y += 5.7 }
  text(ctx, mobile, 6, 78, 5.4, true, "left", 88)
  ctx.lineWidth = 0.5
  ctx.strokeRect(6, 85, 88, 14)
  text(ctx, data.payments[index], 50, 92, 5.6, true, "center", 82)
  text(ctx, "Dispatch   " + data.date, 50, 104.5, 3.5, true, "center")
  barcode(ctx, data.number)
  text(ctx, data.number, 50, 127.5, 3.2, false, "center")
  ctx.fillRect(6, 131, 88, 0.3)
  text(ctx, "FROM   " + company, 6, 135, 3.1, true)
  text(ctx, address, 6, 139.5, 3.1)
  text(ctx, phone, 6, 144, 3.1, true)
}

function labels(data: Label, mark: HTMLImageElement) {
  if (!data.sheet) return Array.from({ length: data.parcels }, (_, i) =>
    page(100, 150, ctx => label(ctx, data, mark, i)))
  return [page(210, 297, ctx => {
    for (let i = 0; i < data.parcels; i++) {
      ctx.save()
      ctx.translate(5.5 + (i % 2) * 104, 5.5 + Math.floor(i / 2) * 145)
      ctx.scale(0.94, 0.94)
      ctx.lineWidth = 0.15
      ctx.setLineDash([1, 1])
      ctx.strokeRect(0, 0, 100, 150)
      ctx.setLineDash([])
      label(ctx, data, mark, i)
      ctx.restore()
    }
  })]
}

function slips(data: Slip, mark: HTMLImageElement) {
  const invoice = data.kind === "invoice"
  const [width, height] = invoice ? [210, 297] : [148, 210]
  const right = width - 10
  const qty = invoice ? right - 78 : right - 6
  const pages: Page[] = []
  let row = 0
  while (row < data.lines.length) {
    const start = row
    pages.push(page(width, height, ctx => {
      brand(ctx, mark, 10, 34)
      text(ctx, invoice ? "INVOICE" : "DELIVERY CHALLAN", right, 14, 5.5, true, "right")
      text(ctx, company, 10, 24, 3.5, true)
      text(ctx, address, 10, 29, 3.2)
      text(ctx, phone + "   ·   info@newsis.lk", 10, 34, 3.2)
      text(ctx, "Order #" + data.number, right, 24, 4.5, true, "right", 52)
      text(ctx, (invoice ? "Ordered   " : "Dispatch   ") + data.date, right, 29.5, 3.2, false, "right")
      if (data.shipment) text(ctx, data.shipment, right, 34, 3.2, false, "right", 50)
      ctx.fillRect(10, 39, right - 10, 0.4)
      text(ctx, invoice ? "BILL TO" : "DELIVER TO", 10, 45, 3, true)
      const { name, phone: mobile, addressLines } = data.recipient
      let y = 51
      for (const s of wrap(ctx, name, right - 10, 4.2, true)) { text(ctx, s, 10, y, 4.2, true); y += 5.4 }
      const addressText = [...addressLines, mobile].filter(Boolean).join("  ·  ")
      for (const s of wrap(ctx, addressText, right - 10, 3.6)) { text(ctx, s, 10, y, 3.6); y += 5 }
      y += 6
      ctx.fillRect(10, y - 5, right - 10, 0.25)
      text(ctx, "ITEM", 10, y, 3.3, true)
      text(ctx, "QTY", qty, y, 3.3, true, "center")
      if (invoice) {
        text(ctx, "UNIT (LKR)", right - 37, y, 3.3, true, "right")
        text(ctx, "TOTAL (LKR)", right, y, 3.3, true, "right")
      }
      ctx.fillRect(10, y + 4.5, right - 10, 0.25)
      y += 11
      for (; row < data.lines.length; row++) {
        const line = data.lines[row]
        const lines = wrap(ctx, line.name, qty - 22, 3.8)
        const next = y + lines.length * 5 + 5
        if (next > height - (invoice ? 68 : 42)) break
        text(ctx, String(line.quantity), qty, y, 3.8, true, "center", 19)
        if (invoice) {
          text(ctx, money(line.unit), right - 37, y, 3.8, false, "right", 29)
          text(ctx, money(line.amount), right, y, 3.8, false, "right", 33)
        }
        for (const s of lines) { text(ctx, s, 10, y, 3.8); y += 5 }
        ctx.fillRect(10, next - 6, right - 10, 0.12)
        y = next
      }
      if (row === start) throw Error("Check the address or item description. It is too long for this format.")
      if (row < data.lines.length) {
        text(ctx, "Continued on next page", right, y + 2, 3.5, true, "right")
      } else if (invoice) {
        const amount = (label: string, value: number, bold = false) => {
          text(ctx, label, right - 42, y, 3.6, bold, "right")
          text(ctx, money(value), right, y, 3.8, bold, "right", 39)
          y += 6
        }
        amount("Shipping", data.shipping)
        if (data.discount) amount("Discount already applied", data.discount)
        if (data.tax) amount("Tax included", data.tax)
        amount("Order total (LKR)", data.total, true)
        amount("Captured", data.captured)
        if (data.refunded) amount("Refunded", data.refunded)
        text(ctx, data.paid ? "PAID" : data.refunded ? "REFUND RECORDED" : "PAYMENT UNCONFIRMED", 10, y, 4.2, true)
        text(ctx, "Website purchase invoice   ·   For a tax invoice, contact NEWSIS.", 10, height - 17, 3.4)
      } else {
        text(ctx, "Total units   " + data.lines.reduce((n, i) => n + i.quantity, 0), 10, y, 3.8, true)
        for (const [x, name] of [[10, "Received by / signature"], [86, "Date"]] as const) {
          ctx.fillRect(x, height - 25, 52, 0.2)
          text(ctx, name, x, height - 20, 3.1)
        }
      }
      text(ctx, "newsis.lk", 10, height - 9, 3.2, true)
      text(ctx, "Page " + (pages.length + 1), right, height - 9, 3.2, false, "right")
    }))
  }
  return pages
}

export async function renderPages(data: PrintData) {
  const mark = new Image()
  mark.src = logo
  await mark.decode()
  return data.kind === "label" ? labels(data, mark) : slips(data, mark)
}
