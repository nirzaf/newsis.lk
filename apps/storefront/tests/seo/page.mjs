// Reads the parts of a server response that a crawler uses. No scripts run and no packages are needed.
const entities = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " }
export const decode = text => text.replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (whole, code) =>
  code[0] !== "#" ? entities[code] ?? whole
    : String.fromCodePoint(code[1].toLowerCase() === "x" ? parseInt(code.slice(2), 16) : Number(code.slice(1))))

function attributes(tag) {
  const found = {}
  for (const [, name, value] of tag.matchAll(/([\w:-]+)="([^"]*)"/g)) found[name.toLowerCase()] = decode(value)
  return found
}
export const text = html => decode(html.replace(/<(script|style|template)\b[\s\S]*?<\/\1>/g, "").replace(/<!--[\s\S]*?-->/g, "").replace(/<[^>]+>/g, " "))
  .replace(/\s+/g, " ").trim()

export async function read(url, options) {
  const response = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(20000), ...options })
  const html = await response.text()
  const tags = name => [...html.matchAll(new RegExp(`<${name}\\b[^>]*>`, "g"))].map(([tag]) => attributes(tag))
  const metas = tags("meta"), links = tags("link")
  const meta = name => metas.filter(tag => tag.name === name || tag.property === name).map(tag => tag.content)
  const main = html.match(/<main\b[\s\S]*<\/main>/)?.[0] ?? ""
  const graphs = [...html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/g)].map(([, json]) => JSON.parse(json))
  return {
    status: response.status, headers: response.headers, html, main, text: text(main), meta,
    titles: [...html.matchAll(/<title[^>]*>([\s\S]*?)<\/title>/g)].map(([, title]) => decode(title)),
    canonicals: links.filter(link => link.rel === "canonical").map(link => link.href),
    alternates: links.filter(link => link.hreflang),
    headings: [...main.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1>/g)].map(([, heading]) => text(heading)),
    anchors: [...html.matchAll(/<a\b[^>]*>/g)].map(([tag]) => attributes(tag).href).filter(Boolean),
    images: [...main.matchAll(/<img\b[^>]*>/g)].map(([tag]) => attributes(tag)),
    cards: [...main.matchAll(/<article class="catalog-card">([\s\S]*?)<\/article>/g)].map(([, card]) => ({
      href: decode(card.match(/<a\b[^>]*href="([^"]*)"/)?.[1] ?? ""),
      alt: decode(card.match(/<img\b[^>]*alt="([^"]*)"/)?.[1] ?? ""),
      text: text(card),
    })),
    data: graphs.flat().flatMap(graph => graph["@graph"] ?? [graph]),
  }
}

/** Page addresses in a sitemap, in order. */
export const locations = xml => [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(([, loc]) => decode(loc))

const absolute = value => typeof value === "string" && /^https?:\/\/\S+$/.test(value)
const required = {
  Product: ["name", "description", "image", "brand", "url", "offers"],
  ProductGroup: ["name", "description", "image", "brand", "url", "productGroupID", "variesBy", "hasVariant"],
  Offer: ["url", "price", "priceCurrency", "availability", "itemCondition", "seller"],
  BreadcrumbList: ["itemListElement"], CollectionPage: ["name", "url", "mainEntity"], ItemList: ["numberOfItems", "itemListElement"],
  OnlineStore: ["name", "url", "logo", "address", "contactPoint"], WebSite: ["name", "url"],
  WebPage: ["name", "url"], AboutPage: ["name", "url"], ContactPage: ["name", "url"], ImageGallery: ["name", "url", "associatedMedia"],
  ImageObject: ["contentUrl", "name"],
}
const banned = ["aggregateRating", "review", "priceValidUntil"]

/** Problems in structured data, following the published rules for the types this shop uses. */
export function checkData(item, path = String(item["@type"])) {
  const problems = []
  const needs = path.endsWith("hasVariant") ? ["name", "image", "sku", "offers"] : required[item["@type"]] ?? []
  for (const key of needs) if (item[key] == null || item[key] === "" || item[key].length === 0) problems.push(`${path}: ${key} is missing`)
  for (const key of banned) if (key in item) problems.push(`${path}: ${key} has no source in the catalogue`)
  if (item["@type"] === "Offer") {
    if (!/^\d+\.\d{2}$/.test(item.price) || Number(item.price) <= 0) problems.push(`${path}: price ${item.price}`)
    if (!/^[A-Z]{3}$/.test(item.priceCurrency)) problems.push(`${path}: currency ${item.priceCurrency}`)
    if (!/^https:\/\/schema\.org\/(InStock|OutOfStock)$/.test(item.availability)) problems.push(`${path}: availability ${item.availability}`)
  }
  for (const axis of item.variesBy ?? []) if (!/^https:\/\/schema\.org\/(size|color|material|pattern)$/.test(axis)) problems.push(`${path}: variesBy ${axis}`)
  for (const list of [item.itemListElement].filter(Array.isArray)) list.forEach((entry, index) => {
    if (index && entry.position !== list[index - 1].position + 1) problems.push(`${path}: positions are not in order`)
    if (!entry.name || !absolute(entry.item ?? entry.url)) problems.push(`${path}: entry ${index + 1} needs a name and an absolute address`)
  })
  for (const key of ["url", "logo", "contentUrl", "merchantReturnLink"]) if (key in item && !absolute(item[key])) problems.push(`${path}: ${key} is not absolute`)
  for (const [key, value] of Object.entries(item)) for (const child of Array.isArray(value) ? value : [value])
    if (child && typeof child === "object" && child["@type"]) problems.push(...checkData(child, `${path}.${key}`))
  return problems
}

/** Rules every indexable page must meet. */
export function checkPage(page, address) {
  const problems = []
  const one = (name, values) => { if (values.length !== 1 || !values[0]) problems.push(`expected one ${name}, found ${JSON.stringify(values)}`) }
  if (page.status !== 200) problems.push(`status ${page.status}`)
  one("title", page.titles); one("description", page.meta("description")); one("canonical", page.canonicals); one("h1", page.headings)
  if (page.canonicals[0] !== address) problems.push(`canonical is ${page.canonicals[0]}`)
  if (page.meta("robots").some(value => value.includes("noindex")) || page.headers.get("x-robots-tag")?.includes("noindex")) problems.push("noindex")
  if (page.titles[0]?.length > 75) problems.push(`title has ${page.titles[0].length} characters`)
  if (page.meta("description")[0]?.length > 165) problems.push(`description has ${page.meta("description")[0].length} characters`)
  for (const name of ["og:title", "og:description", "og:url", "og:image", "og:image:alt", "og:site_name", "twitter:card", "twitter:title", "twitter:image"]) one(name, page.meta(name))
  if (page.meta("og:url")[0] !== address) problems.push("og:url differs from the canonical address")
  if (!absolute(page.meta("og:image")[0])) problems.push("og:image is not absolute")
  if (page.alternates.length === 1) problems.push("hreflang needs at least two real versions")
  if (/cloth(es|ing)|curated collection of products/i.test(page.meta("description")[0])) problems.push("generic shop copy")
  for (const image of page.images) if (!("alt" in image)) problems.push(`image without alt: ${image.src}`)
  if (!page.data.length) problems.push("no structured data")
  for (const item of page.data) problems.push(...checkData(item))
  return problems
}
