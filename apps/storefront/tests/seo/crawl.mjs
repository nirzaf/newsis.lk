// Reads a running shop the way a crawler does and reports every problem. It sends only GET requests.
// node tests/seo/crawl.mjs https://newsis.lk [report.json]
import { writeFileSync } from "node:fs"
import { checkPage, locations, read } from "./page.mjs"

const target = new URL(process.argv[2] || "https://newsis.lk").origin
const problems = [], timings = []
const report = (path, found) => found.forEach(problem => problems.push(`${path}: ${problem}`))

/** Four requests at a time, so the check does not load the shop. */
async function each(items, work) {
  const queue = [...items], results = []
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (let item = queue.shift(); item !== undefined; item = queue.shift()) results.push(await work(item))
  }))
  return results
}
async function visit(path, options) {
  const started = performance.now()
  for (let attempt = 0; ; attempt++) {
    try {
      const page = await read(target + path, options)
      timings.push({ path, status: page.status, ms: Math.round(performance.now() - started), bytes: page.html.length })
      return page
    } catch (error) {
      if (attempt) throw new Error(`${path} did not answer: ${error.message}`)
    }
  }
}

const sitemap = await visit("/sitemap.xml")
const urls = locations(sitemap.html)
const site = new URL(urls[0]).origin
const paths = urls.map(url => url.replace(site, ""))
if (!urls.length) problems.push("The sitemap is empty")
if (new Set(urls).size !== urls.length) problems.push("The sitemap repeats an address")

const pages = new Map(await each(paths, async path => [path, await visit(path)]))
for (const [path, page] of pages) report(path, checkPage(page, site + path))
for (const [name, pick] of [["title", page => page.titles[0]], ["description", page => page.meta("description")[0]]]) {
  const seen = new Map()
  for (const [path, page] of pages) {
    if (seen.has(pick(page))) problems.push(`${path}: same ${name} as ${seen.get(pick(page))}`)
    seen.set(pick(page), path)
  }
}

const products = paths.filter(path => path.includes("/products/"))
const lists = [...pages].filter(([path]) => /\/(store|categories\/[^/]+|collections\/[^/]+)$/.test(path))
const linked = new Set()
for (const [path, page] of lists) {
  if (!page.cards.length || page.text.includes("Loading products")) problems.push(`${path}: no products in the response`)
  let next = page, number = 1
  while (next) {
    next.cards.forEach(card => {
      linked.add(card.href.split("?")[0])
      if (!card.alt || !/LKR|Price unavailable/.test(card.text) || !/In stock|Out of stock/.test(card.text)) problems.push(`${path}: incomplete card ${card.href}`)
    })
    const following = `${path}?page=${++number}`
    next = next.anchors.includes(following) ? await visit(following) : undefined
    if (next && next.status !== 200) problems.push(`${following}: status ${next.status}`)
  }
}
for (const path of products) if (!linked.has(path)) problems.push(`${path}: no list links to it`)

await each(products, async path => {
  const copy = await visit(path + ".md")
  if (copy.status !== 200 || copy.headers.get("x-robots-tag") !== "noindex") problems.push(`${path}.md: status ${copy.status}, robots ${copy.headers.get("x-robots-tag")}`)
  const data = pages.get(path).data.find(item => item["@type"].startsWith("Product"))
  for (const item of data?.hasVariant ?? [data]) {
    const row = copy.html.split("\n").find(line => line.startsWith("|") && line.includes(`| ${item?.sku} |`)) ?? ""
    const stock = item?.offers?.availability?.endsWith("InStock") ? "| In stock |" : "| Out of stock |"
    if (!row.replaceAll(",", "").includes(`${item?.offers?.priceCurrency} ${item?.offers?.price}`) || !row.includes(stock)) problems.push(`${path}: page and Markdown disagree on ${item?.sku}`)
  }
})

const internal = new Set([...pages.values()].flatMap(page => page.anchors)
  .filter(href => href.startsWith("/") && !href.startsWith("//")).map(href => href.split("#")[0]).filter(href => href && !paths.includes(href)))
await each(internal, async href => {
  const page = await visit(href)
  if (page.status >= 400) problems.push(`${href}: linked page answers ${page.status}`)
  // Later pages of a list are found through their links, so the sitemap leaves them out.
  if (page.canonicals[0] === site + href && !/[?&]page=\d+$/.test(href)) problems.push(`${href}: indexable page is not in the sitemap`)
})
const llms = await visit("/llms.txt")
if (llms.status !== 200 || /cloth/i.test(llms.html)) problems.push("/llms.txt: wrong status or description")
for (const [, link] of llms.html.matchAll(/\]\((\S+)\)/g)) if (!urls.includes(link) && link !== site + "/sitemap.xml") problems.push(`/llms.txt: ${link} is not a canonical page`)
const robots = await visit("/robots.txt")
if (!robots.html.includes(`Sitemap: ${site}/sitemap.xml`)) problems.push("/robots.txt: no sitemap address")
for (const path of ["/lk/cart", "/lk/account"]) if (!(await visit(path)).headers.get("x-robots-tag")?.includes("noindex")) problems.push(`${path}: can be indexed`)
if ((await visit("/lk/products/this-product-does-not-exist")).status !== 404) problems.push("A missing product does not answer 404")

const times = timings.map(entry => entry.ms).sort((a, b) => a - b)
const summary = {
  target, checked: new Date().toISOString(), sitemap: urls.length, products: products.length, requests: timings.length,
  responseMs: { median: times[Math.floor(times.length / 2)], p95: times[Math.floor(times.length * .95)] }, problems,
}
if (process.argv[3]) writeFileSync(process.argv[3], JSON.stringify({ ...summary, timings }, null, 1))
console.log(JSON.stringify(summary, null, 1))
process.exitCode = problems.length ? 1 : 0
