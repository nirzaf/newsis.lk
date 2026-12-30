import assert from 'node:assert/strict'
import fs from 'node:fs'
import {syncBuiltinESMExports} from 'node:module'
import {test, mock} from 'node:test'

// Inject synthetic configuration before evaluating api.ts. Never read mounted credentials.
const original = fs.readFileSync
const files = mock.method(fs, 'readFileSync', (path,...args) => {
  if (String(path).startsWith('/run/qts/')) return '{}'
  return original(path,...args)
})
syncBuiltinESMExports()
const {list, admin, erp} = await import('./api.ts')
files.mock.restore()
syncBuiltinESMExports()

test('do not reconcile a partial catalogue or repeated page', async t => {
  const page = {count: 2, products:[{id:'product_1'}]}
  const fetch = t.mock.method(global, 'fetch')
  for (const pages of [
    [page,{count:2, products:[]}],
    [page,page],
    [page,{count:1, products:[]}],
    [{count:0, products:page.products}],
  ]) {
    fetch.mock.mockImplementation(async () => Response.json(pages.shift()))
    await assert.rejects(list('products','id'), /products/)
  }
})

test('a short non-final page resumes at the actual offset', async t => {
  t.mock.method(global, 'fetch', async url => {
    const offset = Number(new URL(url).searchParams.get('offset'))
    assert.ok(offset === 0 || offset === 1)
    return Response.json({count:2, offset, products:[{id:'p'+offset}]})
  })
  assert.deepEqual(await list('products','id'), [{id:'p0'},{id:'p1'}])
})

test('do not retain remote payloads in the run history or console', async t => {
  t.mock.method(global, 'fetch', async () => Response.json({message:'sensitive upstream text'}, {status:503}))
  await assert.rejects(admin('products'), {message:'products 503'})
})

test('repeated full ERP page fails before partial catalogue retirement', async t => {
  const page = Array.from({length:100}, (_,i) => ({name:'sku-'+i}))
  let calls=0
  t.mock.method(global,'fetch',async () => Response.json({data:++calls<=2?page:[]}))
  await assert.rejects(erp('Bin','name'), /ERP/)
  assert.equal(calls,2)
})
