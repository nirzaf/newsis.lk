// A small, fixed Medusa Store API for tests. It never forwards a request, so tests cannot reach a real shop.
import { createServer } from "node:http"

const stamp = "2026-01-02T03:04:05.000Z"
const region = {
  id: "reg_test", name: "Sri Lanka", currency_code: "lkr", metadata: null,
  countries: [{ iso_2: "lk", iso_3: "lka", name: "SRI LANKA", display_name: "Sri Lanka" }],
}
export const categories = [
  { id: "pcat_shave", name: "Shave", handle: "shave" },
  { id: "pcat_skin", name: "Skin", handle: "skin" },
  { id: "pcat_hair", name: "Hair", handle: "hair" },
  { id: "pcat_new", name: "Beard", handle: "beard" },
  { id: "pcat_empty", name: "Empty", handle: "empty" },
].map(category => ({ ...category, description: "", parent_category_id: null, updated_at: stamp, metadata: null }))
export const collections = [
  { id: "pcol_gifts", title: "Gift Sets", handle: "gift-sets", updated_at: stamp, metadata: null },
]

const pixel = Buffer.from("R0lGODlhAQABAIAAAP///wAAACH5BAAAAAAALAAAAAABAAEAAAICRAEAOw==", "base64")

function product({ handle, title, category = "hair", sizes = ["200ml"], price = 500, stock = 5, sale, ean, collection, description, metadata }) {
  const id = "prod_" + handle
  const option = { id: "opt_" + handle, title: "Size" }
  const image = name => `http://127.0.0.1:${port}/static/${name}.gif`
  return {
    id, handle, title, description: description ?? `${title} for everyday use.`,
    thumbnail: image(handle), images: [{ id: "img_" + handle, url: image(handle) }, { id: "img2_" + handle, url: image(handle + "-back") }],
    created_at: stamp, updated_at: stamp, collection_id: collection ?? null, collection: null, tags: [],
    categories: categories.filter(c => c.handle === category),
    options: [{ ...option, values: sizes.map(value => ({ id: "ov_" + handle + value, value })) }],
    metadata: {
      benefits: [`${title} benefit one`], howToUse: `Directions for ${title}.`, marketingDetails: `Details about ${title}.`,
      ingredients: "INTERNAL-INGREDIENTS", erp_template: "INTERNAL-ERP-TEMPLATE", ...metadata,
    },
    variants: sizes.map((size, index) => {
      const amount = price + index * 200
      return {
        id: `variant_${handle}_${index}`, title: size, sku: `SKU-${handle}-${index}`.toUpperCase(), ean: ean ?? null, upc: null, barcode: null,
        manage_inventory: true, allow_backorder: false, inventory_quantity: Array.isArray(stock) ? stock[index] : stock,
        images: sizes.map(value => ({ id: handle + value, url: image(handle + "-" + value) })),
        thumbnail: sizes.length > 1 ? image(handle + "-" + size) : null, product_id: id, metadata: { erp_item_code: "INTERNAL-ERP-CODE", darazLink: "https://www.daraz.lk/products/example.html" },
        options: [{ id: "ov_" + handle + size, value: size, option_id: option.id, option }],
        calculated_price: {
          calculated_amount: sale ?? amount, original_amount: amount, currency_code: "lkr",
          calculated_price: { price_list_type: sale ? "sale" : null }, original_price: { price_list_type: null },
        },
      }
    }),
  }
}

let port = 0
let products = []
let failing = []
let centreDocument = null
const log = []

function reset() {
  failing = []
  centreDocument = null
  products = [
    // Enough hair products for a second page of 24.
    ...Array.from({ length: 27 }, (_, index) => {
      const number = String(index + 1).padStart(2, "0")
      return product({ handle: "hair-tonic-" + number, title: "Newsis Hair Tonic " + number, price: 300 + index * 10 })
    }),
    product({ handle: "shaving-gel-earth", title: "Newsis Shaving Gel Earth", category: "shave", sizes: ["300ml", "500ml", "1L"], price: 385, stock: [0, 4, 0] }),
    product({ handle: "after-shave", title: "Newsis After Shave", category: "skin", stock: 0, ean: "4006381333931" }),
    product({ handle: "sale-scrub", title: "Newsis Sale Scrub", category: "skin", price: 1000, sale: 750, ean: "1234567890123", collection: "pcol_gifts" }),
    product({ handle: "beard-oil", title: 'Newsis Beard "Oil" </script><b>&', category: "beard", description: "A description\nwith <tags> & lines. ".repeat(12) }),
  ].sort((a, b) => a.title.localeCompare(b.title))
}

function list(rows, name, query) {
  const limit = Number(query.get("limit") ?? 50), offset = Number(query.get("offset") ?? 0)
  return { [name]: rows.slice(offset, offset + limit), count: rows.length, limit, offset }
}

/** Like Medusa, leave out metadata and variant details that the request did not name. */
function select({ metadata, variants, categories, ...rest }, fields) {
  const named = new Set(fields.split(/,\s*/))
  const everything = named.has("*variants")
  return {
    ...rest,
    ...(named.has("+metadata") ? { metadata } : {}),
    // Medusa ignores "categories.id" here and returns the relation only when it is named as a whole.
    ...(named.has("*categories") ? { categories } : {}),
    variants: variants.map(({ metadata, images, inventory_quantity, ...variant }) => ({
      ...(everything ? { ...variant, metadata } : { id: variant.id, title: variant.title, thumbnail: variant.thumbnail,
        manage_inventory: variant.manage_inventory, allow_backorder: variant.allow_backorder, calculated_price: variant.calculated_price }),
      ...(named.has("*variants.images") ? { images } : {}),
      ...(/variants\.inventory_quantity/.test(fields) ? { inventory_quantity } : {}),
    })),
  }
}

function store(path, query) {
  const all = key => query.getAll(key).concat(query.getAll(key + "[]"), [...query].filter(([k]) => k.startsWith(key + "[") && k !== key + "[]").map(([, v]) => v))
  const handle = query.get("handle")
  if (path === "/store/storefront" && centreDocument) return {now:Date.now(),revision:1,document:centreDocument}
  if (path === "/store/regions") return list([region], "regions", query)
  if (path === "/store/regions/" + region.id) return { region }
  if (path === "/store/product-categories") return list(categories.filter(c => !handle || c.handle === handle), "product_categories", query)
  if (path === "/store/collections") return list(collections.filter(c => !handle || c.handle === handle), "collections", query)
  if (path === "/store/products") {
    const category = all("category_id"), collection = all("collection_id"), search = query.get("q")?.toLowerCase()
    const rows = products.filter(p => (!handle || p.handle === handle)
      && (!category.length || p.categories.some(c => category.includes(c.id)))
      && (!collection.length || collection.includes(p.collection_id))
      && (!search || p.title.toLowerCase().includes(search)))
    if (query.get("order") === "-title") rows.reverse()
    return list(rows.map(p => select(p, query.get("fields") ?? "")), "products", query)
  }
}

/** Test controls live outside /store, so the storefront proxy cannot reach them. */
function control(path, body) {
  if (path === "/test/reset") return reset(), log.length = 0, {}
  if (path === "/test/storefront") return centreDocument = body.document ?? null, {}
  if (path === "/test/fail") return failing = body.paths, {}
  if (path === "/test/log") return { requests: log }
  if (path === "/test/product") {
    const target = products.find(p => p.handle === body.handle)
    if (body.remove) products = products.filter(p => p !== target)
    if (body.price) for (const variant of target.variants) Object.assign(variant.calculated_price, { calculated_amount: body.price, original_amount: body.price })
    if (body.stock != null) for (const variant of target.variants) variant.inventory_quantity = body.stock
    return {}
  }
}

export function startMockStore(requested = 0) {
  const server = createServer(async (request, response) => {
    const url = new URL(request.url, "http://127.0.0.1")
    if (url.pathname.startsWith("/static/")) return response.writeHead(200, { "Content-Type": "image/gif" }).end(pixel)
    const chunks = []
    for await (const chunk of request) chunks.push(chunk)
    const send = (status, data) => response.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(data))
    if (url.pathname.startsWith("/test/")) return send(200, control(url.pathname, chunks.length ? JSON.parse(Buffer.concat(chunks)) : {}))
    log.push(url.pathname + url.search)
    if (failing.some(path => url.pathname.startsWith(path))) return send(503, { type: "unexpected_state", message: "Offline" })
    const data = request.method === "GET" && store(url.pathname, url.searchParams)
    return data ? send(200, data) : send(404, { type: "not_found", message: "Not found" })
  })
  return new Promise((resolve, reject) => server.once("error", reject).listen(requested, "127.0.0.1", () => {
    port = server.address().port
    reset()
    resolve({ server, port })
  }))
}

if (process.argv[1] === import.meta.filename) {
  const { port } = await startMockStore(Number(process.env.MOCK_PORT || 9100))
  console.log("Mock store on " + port)
}
