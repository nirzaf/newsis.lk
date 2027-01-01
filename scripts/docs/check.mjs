import assert from 'node:assert/strict'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, join, resolve, sep } from 'node:path'
import { JSDOM } from 'jsdom'
import { marked } from 'marked'
import { areas, lessons } from '../../apps/backend/src/admin/guides/catalog.ts'

const root = resolve('docs/release-notes')
const read = file => readFileSync(file, 'utf8')
const files = (dir, pattern) => readdirSync(dir, { recursive: true })
  .filter(name => pattern.test(name)).map(name => join(dir, name))
const matches = (source, pattern) => Array.from(source.matchAll(pattern), match => match[1])
const docs = new Map()
const images = new Set()
let diagrams = 0
let links = 0
let anchors = 0

// Initialise Mermaid against a DOM without executing any page scripts.
const dom = new JSDOM()
globalThis.window = dom.window
globalThis.document = dom.window.document
const { default: mermaid } = await import('mermaid')
mermaid.initialize({ startOnLoad: false, securityLevel: 'strict' })
// The SEO pages follow the same rules, except for the handbook's footer.
for (const file of [...files(root, /\.md$/), ...files(resolve('docs/seo'), /\.md$/)]) {
  const document = JSDOM.fragment(marked.parse(read(file)))
  assert.equal(document.querySelectorAll('h1').length, 1, file)
  for (const heading of document.querySelectorAll('h1,h2,h3,h4,h5,h6')) {
    const id = heading.textContent.toLowerCase().replace(/[^\p{L}\p{N}_ -]/gu, '').replaceAll(' ', '-')
    let candidate = id
    for (let n = 1; document.getElementById(candidate); n++) candidate = id + '-' + n
    heading.id = candidate
  }
  for (const code of document.querySelectorAll('pre code.language-mermaid')) {
    assert.ok(await mermaid.parse(code.textContent), file)
    diagrams++
  }
  docs.set(file, document)
}

for (const [file, document] of docs) {
  const nav = [...document.querySelectorAll('a')].map(a => a.textContent)
  if (file.startsWith(root)) for (const label of ['← Previous', 'Next ·', 'Back to User Guide', 'Back to Release Notes']) {
    assert(nav.some(text => text.startsWith(label)), file + ' missing ' + label)
  }
  for (const el of document.querySelectorAll('a, img')) {
    const image = el.tagName === 'IMG'
    const href = el.getAttribute(image ? 'src' : 'href')
    if (!image && /^https:\/\//.test(href)) continue
    assert(href && !href.startsWith('/') && !href.includes(':'), file + ' invalid link ' + href)
    const [path, hash] = decodeURIComponent(href).split('#')
    const target = path ? resolve(dirname(file), path) : file
    assert(target.startsWith(process.cwd() + sep) && statSync(target).isFile(), file + ' → ' + href)
    if (hash) {
      assert(docs.get(target)?.getElementById(hash), file + ' missing anchor ' + href)
      anchors++
    }
    if (image) {
      assert(el.getAttribute('alt')?.trim(), file + ' missing caption')
      const bytes = readFileSync(target)
      assert.equal(bytes.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', href)
      assert(bytes.readUInt32BE(16) && bytes.readUInt32BE(20), href)
      images.add(target)
    } else links++
  }
}
assert.deepEqual(images, new Set(files(join(root, 'assets'), /\.png$/)))

// Compare the matrix to the actual source sets, including removed entries.
const routes = dir => files(dir, /\.tsx?$/).map(file =>
  file.replaceAll('\\', '/').endsWith('/__root.tsx') ? '__root' : read(file).match(/createFileRoute\(["']([^"']+)["']\)/)[1])
const field = 'newsis-field-sales'
const app = field + '/newsis_field_sales/newsis_field_sales'
const portal = read('newsis_sidebar/newsis_sidebar/www/newsis.py').split('AREAS = (')[1].split('\n)')[0]
const workspace = read(field + '/apps/management/Workspace.tsx')
const pages = workspace.match(/export const pages\s*=\s*\{([^}]*)\}/)
assert(pages, 'Update the handbook checker for the management workspace page registry')
const tabs = matches(pages[1], /\w+:\s*\[\s*['"]([^'"]+)['"]/g)
assert(tabs.length && tabs.length === matches(pages[1], /(\w+):/g).length,
  'Could not read all management workspace labels')
const matrix = docs.get(join(root, 'coverage.md'))
const groups = {
  'storefront-route-modules': routes('apps/storefront/src/routes'),
  'commerce-admin-destinations': [
    ...files('apps/backend/src/admin/routes', /\/?page\.tsx$/).map(path =>
      path.replaceAll('\\', '/').replace('apps/backend/src/admin/routes', '/app').replace('/page.tsx', '')),
    ...areas.map(area => '/app' + area.path),
  ],
  'staff-portal-areas': matches(portal, /\("([^"]+)"/g),
  'field-sales-route-modules': routes(field + '/src/routes'),
  'dashboard-tabs': tabs,
  'field-sales-methods': Array.from((read(app + '/api/v1.py') + '\n' + read(app + '/expenses.py')).matchAll(
    /@frappe\.whitelist\(methods=\["(\w+)"\]\)\s+def (\w+)\(/g), m => m[1] + ' ' + m[2]),
  'confidential-sales-methods': Array.from(read(app + '/confidential.py').matchAll(
    /@frappe\.whitelist\(methods=\["(\w+)"\]\)\s+@protected\s+def (\w+)\(/g), m => m[1] + ' ' + m[2]),
  'field-sales-document-models': files(app + '/field_sales/doctype', /\.json$/).map(p => JSON.parse(read(p)).name),
}
let entries = 0
for (const [id, expected] of Object.entries(groups)) {
  const rows = [...matrix.getElementById(id).nextElementSibling.querySelectorAll('tbody tr')]
  const actual = rows.map(row => {
    assert(row.querySelector('td a[href]'), id + ' missing guide')
    return row.querySelector('td code').textContent
  })
  assert.deepEqual(actual.sort(), expected.sort(), 'Update coverage for ' + id)
  entries += expected.length
}
assert(matrix.textContent.includes(entries + ' of ' + entries + ' source entries'))
const index = docs.get(join(root, 'user-guide/feature-index.md'))
const tasks = [...index.querySelectorAll('li a')]
assert.equal(new Set(tasks.map(a => a.textContent)).size, tasks.length)
assert(matrix.textContent.includes(tasks.length + ' named tasks'))
assert.deepEqual(tasks.filter(a => a.getAttribute('href').startsWith('admin-reference.md#'))
  .map(a => a.textContent).sort(), lessons.map(lesson => lesson.title).sort())
for (const link of matches(read('apps/backend/src/admin/guides/guide.tsx'), /href=\{docs \+ "([^"]+)"\}/g)) {
  assert(docs.has(join(root, link)), 'Missing Admin destination ' + link)
}
console.log(docs.size, 'pages,', links, 'internal links including', anchors, 'anchors,',
  images.size, 'screenshots,', diagrams, 'diagrams,', tasks.length, 'tasks,', entries, 'matrix entries')
