// Runs the real reconciliation against in-memory ERPNext and Medusa replies. Needs fixture files in /run/qts.
import assert from 'node:assert/strict'
import {reconcile} from './sync.ts'
import {warehouse} from './policy.ts'

const item={name:'N1',variant_of:'T1',attribute:'Size',attribute_value:'100ml',item_name:'Tonic',description:'d',stock_uom:'Pcs',
 item_group:'Hair',disabled:0,is_stock_item:1,is_sales_item:1,allow_negative_stock:1,image:'/files/a.jpg'}
const template={...item,name:'T1',variant_of:null,has_variants:1,custom_qts_handle:'tonic',attribute_value:null,allow_negative_stock:0}
const erp={Item:[template,item],'Item Price':[{item_code:'N1',price_list:'RETAIL',currency:'LKR',uom:'Pcs',packing_unit:0,price_list_rate:500}],
 Bin:[],Warehouse:[{name:warehouse}],'Price List':[{name:'RETAIL'}]}
const url='https://erp.newsis.lk/files/a.jpg'
const level={location_id:'loc',stocked_quantity:0,reserved_quantity:0}
const inventory={id:'inv',sku:'N1',location_levels:[level]}
const variant={id:'v1',sku:'N1',title:'100ml',thumbnail:url,manage_inventory:true,allow_backorder:false,variant_rank:0,metadata:{},
 options:[{value:'100ml'}],prices:[{id:'pr',currency_code:'lkr',amount:500}],inventory_items:[{inventory_item_id:'inv',required_quantity:1}],images:[]}
const product={id:'p1',handle:'tonic',title:'Tonic',status:'published',metadata:{erp_template:'T1'},categories:[{id:'c1'}],images:[{id:'i1',url}],
 variants:[variant],options:[{id:'o1',title:'Size',values:[{value:'100ml'}]}]}
const shop={products:[product],'inventory-items':[inventory],'stock-locations':[{id:'loc',name:warehouse,sales_channels:[{id:'sc'}]}],
 stores:[{id:'s',default_sales_channel_id:'sc',default_location_id:'loc'}],'product-categories':[{id:'c1',name:'Hair',handle:'hair'}],
 'shipping-profiles':[{id:'sp',type:'default'}]}
global.fetch=async(target,opts={})=>{
 const u=new URL(target)
 if(u.hostname==='erpnext-frontend-1')return Response.json({data:erp[decodeURIComponent(u.pathname.split('/').pop())]})
 const path=u.pathname.replace('/admin/','')
 if(opts.method!=='POST')return Response.json({[path.replaceAll('-','_')]:shop[path],count:shop[path].length})
 const data=JSON.parse(opts.body)
 // Medusa strips empty top-level metadata strings, including intentional clears.
 if(data.metadata)for(const [key,value] of Object.entries(data.metadata))if(value==='')delete data.metadata[key]
 if(path==='products/p1')Object.assign(product,data)
 else if(path==='products/p1/variants/v1')Object.assign(variant,data)
 else if(path==='products/p1/variants/v1/images/batch')variant.images=[{id:'i1'}]
 else if(path==='inventory-items/inv/location-levels/loc')Object.assign(level,data)
 else throw Error('Unexpected write '+path)
 return Response.json({})
}
const db={query:async()=>({rows:[]})}
const run=async(issues=0)=>{const r=await reconcile(db,1);assert.equal(r.issues.length,issues,r.issues.join());return r}

await run()
assert.equal(variant.allow_backorder,true,'a made-to-order item without stock can be sold')
assert.equal((await run()).writes,0,'a repeated run changes nothing')

item.custom_qts_daraz='https://example.invalid/product'
template.custom_qts_usage='Apply daily'
await run()
assert.equal(product.metadata.howToUse,'Apply daily')
assert.equal(variant.metadata.darazLink,item.custom_qts_daraz)
item.custom_qts_daraz=''
template.custom_qts_usage=''
assert.equal((await run()).writes,2,'one product and one variant are cleared')
assert.equal(product.metadata.howToUse,undefined)
assert.equal(variant.metadata.darazLink,undefined)
assert.equal((await run()).writes,0,'cleared metadata stays cleared on replay')

// Open orders may exceed the stock that is left.
erp.Bin=[{item_code:'N1',warehouse,actual_qty:1}]
Object.assign(level,{stocked_quantity:4,reserved_quantity:3})
await run()
assert.equal(level.stocked_quantity,1)

// Without the ERPNext setting, the old limits apply.
item.allow_negative_stock=0
Object.assign(level,{stocked_quantity:4,reserved_quantity:3})
await run(1)
assert.equal(variant.allow_backorder,false)
level.reserved_quantity=0
await run()

// A missing price or a disabled item always stops sales.
for(const [target,key,bad,good] of [[erp['Item Price'][0],'price_list_rate',0,500],[item,'disabled',1,0]]){
 Object.assign(item,{allow_negative_stock:1})
 await run()
 assert.equal(variant.allow_backorder,true)
 target[key]=bad
 await run(key==='disabled'?0:1)
 assert.equal(variant.allow_backorder,false,key)
 assert.equal(product.status,'draft')
 assert.equal(level.stocked_quantity,0)
 target[key]=good
}
await run()
assert.equal(variant.allow_backorder,true)

// A size that left the template, and a template that left the shop, stop as well.
item.variant_of='OTHER'
await run()
assert.equal(variant.allow_backorder,false)
item.variant_of='T1'
await run()
template.custom_qts_handle=''
erp.Item.push({...template,name:'T2',custom_qts_handle:'other'})
await run()
assert.equal(variant.allow_backorder,false)
assert.equal(product.status,'draft')
console.log('Made-to-order, limited, disabled, unpriced and removed items passed')
