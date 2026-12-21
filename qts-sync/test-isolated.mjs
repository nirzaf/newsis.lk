// Run only on the disposable verification network with a database clone.
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {reconcile} from './sync.ts'
import {admin} from './api.ts'
import {warehouse,rate,available} from './policy.ts'
const rows=JSON.parse(readFileSync('/tmp/fixture.json','utf8'))
const old=global.fetch
global.fetch=async(url,opts)=>{
 const u=new URL(url)
 if(u.hostname==='erpnext-frontend-1'){
   const dt=decodeURIComponent(u.pathname.split('/').pop())
   return Response.json({data:rows[dt]})
 }
 assert.equal(u.hostname,'medusa-app-1')
 return old(url,opts)
}
const maps=new Map()
const fake={query:async(sql,args)=>{
 if(sql.startsWith('insert into mappings'))maps.set(args[0],{template:args[1],product_id:args[2]})
 return {rows:[...maps.values()]}
}}
const run=async(issues=0)=>{
 const r=await reconcile(fake,1)
 console.log(JSON.stringify(r).slice(0,600))
 assert.equal(r.issues.length,issues)
 return r
}
assert.equal(available({warehouse,actual_qty:15,reserved_qty:5,reserved_stock:5,reserved_qty_for_production:1}),9)
assert.equal(available({warehouse,actual_qty:-1}),0)
const code='NEWSIS-BAYRUM-350ML'
const t=rows.Item.find(x=>x.name==='NEWSIS-BAYRUM')
const v=rows.Item.find(x=>x.name===code)
const price=rows['Item Price'].find(x=>x.item_code===code)
const product=async()=> (await admin('products?handle=bayrum&fields=id,title,status,*variants,*variants.prices,*variants.options')).products[0]
const level=async()=> (await admin('inventory-items?sku='+code+'&fields=sku,*location_levels')).inventory_items[0].location_levels[0]
t.item_name='Sandbox title'
price.price_list_rate=612
rows.Bin=[{item_code:code,warehouse,actual_qty:17,reserved_qty:3,reserved_stock:3}]
await run()
let p=await product()
assert.equal(p.title,t.item_name)
assert.equal(p.variants[0].prices[0].amount,612)
assert.equal((await level()).stocked_quantity,14)
assert.equal((await run()).writes,0)
price.valid_upto='2000-01-01'
await run(1)
assert.equal((await product()).status,'draft')
assert.equal((await level()).stocked_quantity,0)
price.valid_upto=null
rows.Item.push({...t,name:'TEST',custom_qts_handle:'sandbox-only'},{...v,name:'TEST-350',variant_of:'TEST'})
rows['Item Price'].push({...price,item_code:'TEST-350'})
await run()
assert.equal((await product()).status,'published')
assert.equal((await level()).stocked_quantity,14)
rows.Item.push({...v,name:'TEST-500',variant_of:'TEST',attribute_value:'500ml'})
rows['Item Price'].push({...price,item_code:'TEST-500'})
await run()
assert.equal((await run()).writes,0)
v.disabled=1
await run()
assert.equal((await product()).status,'draft')
assert.equal((await level()).stocked_quantity,0)
v.disabled=0
v.image='/files/test-only.jpg'
t.item_group='Hair'
await run()
assert.equal((await product()).variants[0].thumbnail,'https://erp.newsis.lk/files/test-only.jpg')
assert.equal((await level()).stocked_quantity,14)
assert.equal((await run()).writes,0)
console.log('Isolated verification passed')
