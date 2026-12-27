export type Page = { width: number; height: number; image: string }

// Embed the browser-rendered page as a single JPEG. This preserves local-script
// glyphs and exact label dimensions without an external PDF or font service.
export function pdf(pages: Page[]) {
  const chunks: BlobPart[] = []
  const offsets = [0]
  let size = 0
  function write(value: string | Uint8Array) {
    // PDF structural tokens below are ASCII only.
    chunks.push(value as BlobPart)
    size += value.length
  }
  function object(body: string, stream?: Uint8Array) {
    const id = offsets.length
    offsets.push(size)
    write(id + " 0 obj\n<< " + body)
    if (stream) {
      write(" /Length " + stream.length + " >>\nstream\n")
      write(stream)
      write("\nendstream\n")
    } else write(" >>\n")
    write("endobj\n")
  }

  write("%PDF-1.4\n")
  object("/Type /Catalog /Pages 2 0 R")
  const children = pages.map((_, i) => (3 + 3 * i) + " 0 R")
  object("/Type /Pages /Kids [" + children.join(" ") + "] /Count " + pages.length)
  for (const { width, height, image } of pages) {
    const w = (width * 72 / 25.4).toFixed(4)
    const h = (height * 72 / 25.4).toFixed(4)
    const id = offsets.length
    object(`/Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Contents ${id + 1} 0 R ` +
      `/Resources << /XObject << /Print ${id + 2} 0 R >> >>`)
    object("", new TextEncoder().encode(`q ${w} 0 0 ${h} 0 0 cm /Print Do Q`))
    const bytes = Uint8Array.from(atob(image.split(",")[1]), c => c.charCodeAt(0))
    object(`/Type /XObject /Subtype /Image /Width ${width * scale} /Height ${height * scale} ` +
      "/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode", bytes)
  }
  const xref = size
  write("xref\n0 " + offsets.length + "\n0000000000 65535 f \n")
  for (const offset of offsets.slice(1)) write(String(offset).padStart(10, "0") + " 00000 n \n")
  write(`trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`)
  return new Blob(chunks, { type: "application/pdf" })
}

export const scale = 10 // pixels per millimetre

export function download(pages: Page[], name: string) {
  const link = document.createElement("a")
  link.href = URL.createObjectURL(pdf(pages))
  link.download = name + ".pdf"
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 30000)
}

// Only the document pages enter the print context. No Admin chrome, customer
// fields from other panels, or dynamic HTML are copied into it.
export async function printPages(pages: Page[]) {
  const frame = document.createElement("iframe")
  frame.style.cssText = "position:fixed;width:1px;height:1px;left:-100px;border:0"
  frame.title = "Order print output"
  document.body.appendChild(frame)
  try {
    const win = frame.contentWindow!
    const doc = win.document
    const { width, height } = pages[0]
    const css = doc.createElement("style")
    css.textContent = `@page{size:${width}mm ${height}mm;margin:0}body{margin:0}
      img{display:block;width:${width}mm;max-height:${height}mm}img+img{break-before:page}`
    doc.head.appendChild(css)
    await Promise.all(pages.map(page => {
      const image = doc.createElement("img")
      image.src = page.image
      doc.body.appendChild(image)
      return image.decode()
    }))
    win.addEventListener("afterprint", () => frame.remove(), { once: true })
    win.print()
    setTimeout(() => frame.remove(), 120000)
  } catch {
    frame.remove()
    throw Error("The print dialog could not open. Download the PDF to print instead.")
  }
}
