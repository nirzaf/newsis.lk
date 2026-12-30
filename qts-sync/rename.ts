// Offline maintenance. Pause both workers before applying the reviewed ERPNext rename plan.
import {admin,list} from './api.ts'
import {readFileSync} from 'node:fs'
import pg from 'pg'

const mode = process.argv[3] ?? 'check'
if (!['check','apply','reverse'].includes(mode)) throw Error('Expected check, apply or reverse')
const plan = JSON.parse(readFileSync(process.argv[2], 'utf8'))
const widen = plan.length === 102 && plan.every(r => r.action === 'rename' &&
  /^[NT][0-9]{3}$/.test(r.old) && !r.old.endsWith('000') &&
  r.code === r.old[0] + '0' + r.old.slice(1))
const rows = plan.filter(r => r.action === 'rename' && r.commerce === true)
if (rows.length !== 27 || new Set(rows.map(r => r.code)).size !== rows.length ||
    new Set(rows.map(r => r.old)).size !== rows.length ||
    !widen && rows.some(r => !/^N[0-9]{3}$/.test(r.code) || !/^NEWSIS-[A-Z0-9-]+$/.test(r.old))) {
  throw Error('Unexpected variant plan')
}

const db = new pg.Client()
await db.connect()
try {
  await db.query('BEGIN')
  const lock = await db.query('SELECT pg_try_advisory_xact_lock(810017) AS acquired')
  if (!lock.rows[0].acquired) throw Error('Catalogue reconciliation is running')
  const {rows: mappings} = await db.query('SELECT sku,product_id,variant_id,inventory_id FROM mappings')
  const products = await list('products','id,*variants,*variants.inventory_items')
  const inventory = await list('inventory-items','id,sku')
  const changes = rows.map(({old,code}) => {
    const aliases = [old,code]
    const matches = products.flatMap(p => p.variants.filter(v => aliases.includes(v.sku)).map(v => ({p,v})))
    const items = inventory.filter(i => aliases.includes(i.sku))
    const links = mappings.filter(m => aliases.includes(m.sku))
    if (matches.length !== 1 || items.length !== 1 || links.length !== 1) throw Error('Collision or missing SKU '+code)
    const [{p,v}] = matches
    const [i] = items
    const [link] = links
    if (v.inventory_items.length !== 1 || v.inventory_items[0].inventory_item_id !== i.id ||
        link.product_id !== p.id || link.variant_id !== v.id || link.inventory_id !== i.id ||
        !aliases.includes(v.metadata?.erp_item_code)) throw Error('Wrong variant or inventory link '+code)
    return {target:mode === 'reverse' ? old : code,p,v,i,link,aliases}
  })
  let pending = 0
  for (const {target,p,v,i,link,aliases} of changes) {
    if ([v.sku,v.metadata.erp_item_code,i.sku,link.sku].every(sku => sku === target)) continue
    pending++
    if (mode === 'check') continue
    // A retry can complete a previous partial API update using the same immutable IDs.
    if (v.sku !== target || v.metadata.erp_item_code !== target) {
      await admin('products/'+p.id+'/variants/'+v.id,{sku:target,metadata:{...v.metadata,erp_item_code:target}})
    }
    const path = 'inventory-items/'+i.id
    const {inventory_item} = await admin(path+'?fields=id,sku')
    if (inventory_item.id !== i.id || !aliases.includes(inventory_item.sku)) throw Error('Inventory changed '+target)
    if (inventory_item.sku !== target) await admin(path,{sku:target})
    if (link.sku !== target) {
      const result = await db.query(
        'UPDATE mappings SET sku=$1 WHERE sku=$2 AND product_id=$3 AND variant_id=$4 AND inventory_id=$5',
        [target,link.sku,p.id,v.id,i.id])
      if (result.rowCount !== 1) throw Error('Mapping changed '+target)
    }
  }
  await db.query('COMMIT')
  console.log({mode,checked:changes.length,[mode === 'check' ? 'pending' : 'changed']:pending})
} catch (error) {
  await db.query('ROLLBACK')
  throw error
} finally {
  await db.end()
}
