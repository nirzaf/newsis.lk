// Offline maintenance. Pause catalog reconciliation before changing either side.
import {admin,list} from './api.ts'
import {readFileSync} from 'node:fs'

const rows=JSON.parse(readFileSync(process.argv[2],'utf8')).filter(r=>r.action==='rename')
const apply=process.argv[3]==='apply'
const products=await list('products','id,*variants,*variants.inventory_items')
const inventory=await list('inventory-items','id,sku')
const changes=rows.map(({old,code})=>{
 const matches=products.flatMap(p=>p.variants.filter(v=>[old,code].includes(v.sku)).map(v=>({p,v})))
 const items=inventory.filter(i=>[old,code].includes(i.sku))
 if(matches.length!==1||items.length!==1)throw Error('Collision or missing SKU '+code)
 const [{p,v}]=matches
 if(v.inventory_items.length!==1||v.inventory_items[0].inventory_item_id!==items[0].id)
   throw Error('Wrong inventory link '+code)
 return {old,code,p,v,i:items[0]}
})
if(changes.length!==8||new Set(changes.map(c=>c.v.id)).size!==8)throw Error('Unexpected plan')
for(const {code,p,v,i} of changes){
 if(apply){
  if(v.sku!==code||v.metadata?.erp_item_code!==code)
   await admin('products/'+p.id+'/variants/'+v.id,{sku:code,metadata:{...v.metadata,erp_item_code:code}})
  const {inventory_item}=await admin('inventory-items/'+i.id+'?fields=id,sku')
  if(inventory_item.sku!==code)await admin('inventory-items/'+i.id,{sku:code})
 }
 console.log(code,v.id,i.id,v.sku,i.sku)
}
