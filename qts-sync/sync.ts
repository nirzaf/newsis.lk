import { isDeepStrictEqual as equal } from 'node:util'
import {admin,erp,list,secret} from './api.ts'
import {warehouse,rate,available,image,lines,checkSku} from './policy.ts'

const aliases=JSON.parse(secret('images.json'))
const photo=path=>aliases[path]||image(path)
const fields='id,handle,title,status,description,metadata,thumbnail,*categories,*images,*variants,*variants.options,*variants.prices,*variants.inventory_items,*variants.images,*options,*options.values'
// Medusa omits blank metadata strings on read. Compare their stored shape,
// while still sending the original empty value to clear a populated field.
const storedMetadata=value=>Object.fromEntries(Object.entries(value??{}).filter(([,v])=>v!==''))
const delta=(existing,desired)=>Object.fromEntries(Object.entries(desired).filter(([k,v])=>
 k==='metadata' ? !equal(storedMetadata(existing[k]),storedMetadata(v)) : !equal(existing[k],v)))
const one=(xs,what)=>{if(xs.length!==1)throw Error('Expected one '+what+', got '+xs.length);return xs[0]}
const unique=(rows,key)=>{const ids=new Set(rows.map(r=>r[key]));if(ids.size!==rows.length)throw Error('Duplicate '+key)}
const slug=x=>x.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')
const activePrice=p=>p.currency_code==='lkr'&&!p.min_quantity&&!p.max_quantity&&!Object.keys(p.rules||{}).length
export async function reconcile(db,runId,projection=null,checkStock=async()=>{}){
 const stats={templates:0,variants:0,writes:0,stock:0,issues:[] as string[]}
 const write=async(path,data)=>{
   const out=await admin(path,data)
   stats.writes++
   await db.query('insert into changes(run_id,path,fields) values($1,$2,$3)',[runId,path,Object.keys(data)])
   return out
 }
 const [items,prices,bins,wh,pl]=await Promise.all([
   erp('Item','name item_name description stock_uom item_group disabled is_stock_item is_sales_item allow_negative_stock has_variants variant_of image attributes.attribute attributes.attribute_value custom_qts_handle custom_qts_gender custom_qts_benefits custom_qts_ingredients custom_qts_usage custom_qts_marketing custom_qts_daraz'),
   erp('Item Price','name item_code currency price_list uom price_list_rate valid_from valid_upto customer batch_no packing_unit',{price_list:'RETAIL'}),
   erp('Bin','name item_code warehouse actual_qty reserved_qty reserved_stock reserved_qty_for_production reserved_qty_for_sub_contract reserved_qty_for_production_plan',{warehouse}),
   erp('Warehouse','name',{name:warehouse,disabled:0,is_group:0}),
   erp('Price List','name',{name:'RETAIL',enabled:1,selling:1,currency:'LKR'})])
 one(wh,'ERP warehouse');one(pl,'active RETAIL LKR list');unique(bins,'item_code')
 const today=new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Colombo'})
 const [products,inventory,locations,stores,categories,shipping]=await Promise.all([
   list('products',fields),list('inventory-items','id,sku,*location_levels'),
   list('stock-locations','id,name,*sales_channels'),list('stores','id,default_sales_channel_id,default_location_id'),
   list('product-categories','id,name,handle'),list('shipping-profiles','id,name,type')])
 const store=one(stores,'store'),channel=store.default_sales_channel_id
 if(!channel)throw Error('No default sales channel')
 const templates=items.filter(x=>x.has_variants&&x.custom_qts_handle)
 if(!templates.length)throw Error('Empty ERP catalog, changes suspended')
 unique(templates,'custom_qts_handle')
 const prior=(await db.query('select * from mappings')).rows
 let loc=locations.find(l=>l.name===warehouse)
 if(!loc)loc=(await write('stock-locations',{name:warehouse})).stock_location
 if(!loc.sales_channels?.some(c=>c.id===channel))await write('stock-locations/'+loc.id+'/sales-channels',{add:[channel]})
 if(!store.default_location_id)await write('stores/'+store.id,{default_location_id:loc.id})
 // A discontinued size must not stay on sale because it was once made to order.
 const retire=async(p,v)=>{
   if(v.allow_backorder)await write('products/'+p.id+'/variants/'+v.id,{allow_backorder:false})
   await stock(v,0)
 }
 const stock=async(v,qty,active=false,madeToOrder=false)=>{
   const link=one(v.inventory_items,v.sku+' inventory link')
   if(+link.required_quantity!==1)throw Error('Unexpected inventory multiplier')
   let inv=inventory.find(x=>x.id===link.inventory_item_id)
   if(!inv)inv=(await admin('inventory-items/'+link.inventory_item_id+'?fields=id,sku,*location_levels')).inventory_item
   if(inv.sku!==v.sku)throw Error('Stock SKU mismatch '+v.sku)
   const level=inv.location_levels.find(l=>l.location_id===loc.id)
   if(projection?.blocked?.includes(v.sku))throw Error('Order exception for '+v.sku)
   if(active&&projection){
     const matched=projection.pending[inv.id]?.[loc.id]??0
     const overlap=Math.min(matched,Number(level?.reserved_quantity??0))
     qty=available(bins.find(x=>x.item_code===v.sku),overlap,projection.returned[v.sku]??0)
   }
   if(!level||+level.stocked_quantity!==qty){
     await checkStock()
     if(!madeToOrder&&level&&qty<+level.reserved_quantity)throw Error(v.sku+' ERP availability below QTS reservations')
     await write('inventory-items/'+inv.id+'/location-levels'+(level?'/'+loc.id:''),level?{stocked_quantity:qty}:{location_id:loc.id,stocked_quantity:qty})
     stats.stock++
   }
   return {id:inv.id,qty}
 }
 for(const t of templates){
  try{
   const handle=t.custom_qts_handle
   if(!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(handle)||t.attribute!=='Size')throw Error('Expected slug and Size template')
   const mapped=prior.find(m=>m.template===t.name)
   let p=products.find(p=>p.id===mapped?.product_id)||products.find(p=>p.handle===handle)
   if(p?.metadata?.erp_template && p.metadata.erp_template!==t.name)throw Error('Handle conflict')
   const variants=items.filter(x=>x.variant_of===t.name)
   unique(variants,'name');unique(variants,'attribute_value')
   const desired=variants.map(v=>{
     if(v.attribute!=='Size'||!v.attribute_value)throw Error('Invalid Size '+v.name)
     const price=rate(v,prices,today)
     const enabled=checkSku(t,v)
     if(enabled&&price===null)stats.issues.push('Missing or ambiguous RETAIL price '+v.name)
     const qty=enabled&&price!==null?available(bins.find(x=>x.item_code===v.name)):0
     // ERPNext decides per item whether it can be sold before it is made.
     const madeToOrder=enabled&&price!==null&&!!v.allow_negative_stock
     return {sku:v.name,size:v.attribute_value,price,qty,enabled,madeToOrder,url:photo(v.image||t.image),link:v.custom_qts_daraz||'',itemName:v.item_name}
   })
   const good=desired.filter(v=>v.enabled&&v.price!==null)
   if(!p&&!good.length)continue
   if(p&&!mapped&&!p.metadata?.erp_template&&!p.variants.some(q=>desired.some(v=>v.sku===q.sku)))throw Error('Existing product is unrelated')
   if(!good.length&&p.status!=='draft')await write('products/'+p.id,{status:'draft'})
   for(const old of p?.variants||[])if(!desired.some(v=>v.sku===old.sku))await retire(p,old)
   if(!desired.length)continue
   const catHandle=slug(t.item_group)
   let cat=categories.find(c=>c.handle===catHandle)
   if(!cat){
     cat=(await write('product-categories',{name:t.item_group,handle:catHandle,is_active:true,is_internal:false})).product_category
     categories.push(cat)
   }
   const base={title:t.item_name,description:t.description||'',handle,thumbnail:photo(t.image)||desired[0].url}
   const urls=[...new Set([base.thumbnail,...desired.map(v=>v.url)].filter(Boolean))]
   const refresh=async()=>p=(await admin('products/'+p.id+'?fields='+encodeURIComponent(fields))).product
   const createVariant=v=>({title:v.size,sku:v.sku,manage_inventory:true,allow_backorder:v.madeToOrder,options:{Size:v.size},prices:[{currency_code:'lkr',amount:v.price}]})
   if(!p){
     const profile=one(shipping.filter(x=>x.type==='default'),'default shipping profile')
     p=(await write('products',{...base,status:'draft',metadata:{erp_template:t.name},categories:[{id:cat.id}],images:urls.map(url=>({url})),sales_channels:[{id:channel}],shipping_profile_id:profile.id,
       options:[{title:'Size',values:good.map(v=>v.size)}],variants:good.map(createVariant)})).product
     await refresh()
   }
   const route='products/'+p.id
   const rank=v=>p.variants.find(x=>x.sku===v.sku)?.variant_rank??9999
   desired.sort((a,b)=>rank(a)-rank(b))
   const first=desired.find(v=>v.enabled&&v.price!==null)||desired[0]
   const metadata={...p.metadata,erp_template:t.name,id:handle,name:t.item_name,description:base.description,category:catHandle,
    gender:t.custom_qts_gender||'',ingredients:lines(t.custom_qts_ingredients),benefits:lines(t.custom_qts_benefits),
    howToUse:t.custom_qts_usage||'',marketingDetails:t.custom_qts_marketing||'',darazLink:t.custom_qts_daraz||first.link,
    size:first.size,price:first.price,image:base.thumbnail,
    sizes:desired.filter(v=>v.enabled&&v.price!==null).map(v=>({label:v.size,price:v.price,image:v.url,link:v.link}))}
   const patch:any=delta(p,{...base,metadata})
   if(p.categories.length!==1||p.categories[0].id!==cat.id)patch.categories=[{id:cat.id}]
   if(!equal(p.images.map(x=>x.url).sort(),[...urls].sort()))patch.images=urls.map(url=>({url,id:p.images.find(i=>i.url===url)?.id}))
   if(Object.keys(patch).length)await write(route,patch)
   if(patch.images)await refresh()
   const option=one(p.options.filter(o=>o.title==='Size'),'Size option')
   const add=good.map(x=>x.size).filter(size=>!option.values.some(y=>y.value===size))
   if(add.length){
     await write(route+'/options/batch',{update:[{product_option_id:option.id,add:add.map(value=>({value}))}]})
     await refresh()
   }
   for(const v of desired){
    let x=p.variants.find(x=>x.sku===v.sku)
    if(!x&&(!v.enabled||v.price===null))continue
    if(!x){
     await write(route+'/variants',createVariant(v))
     await refresh()
     x=one(p.variants.filter(x=>x.sku===v.sku),v.sku)
    }
    const path=route+'/variants/'+x.id
    const update:any=delta(x,{title:v.size,thumbnail:v.url,manage_inventory:true,allow_backorder:v.madeToOrder,
     metadata:{...x.metadata,erp_item_code:v.sku,item_name:v.itemName,size:v.size,darazLink:v.link,image:v.url}})
    if(!x.options.some(o=>o.value===v.size))update.options={Size:v.size}
    const standard=x.prices.filter(activePrice)
    if(standard.length>1)throw Error('Multiple LKR prices '+v.sku)
    if(v.price!==null&&(!standard.length||+standard[0].amount!==v.price)){
     update.prices=x.prices.map(q=>({id:q.id,currency_code:q.currency_code,amount:activePrice(q)?v.price:q.amount,min_quantity:q.min_quantity,max_quantity:q.max_quantity,rules:q.rules||{}}))
     if(!standard.length)update.prices.push({currency_code:'lkr',amount:v.price})
    }
    if(Object.keys(update).length)await write(path,update)
    const img=p.images.find(i=>i.url===v.url)
    if(img&&!x.images.some(i=>i.id===img.id))await write(path+'/images/batch',{add:[img.id],remove:x.images.filter(i=>p.images.some(pi=>pi.id===i.id)).map(i=>i.id)})
    const {id:inv,qty}=await stock(x,v.qty,v.enabled&&v.price!==null,v.madeToOrder)
    await db.query(`insert into mappings(sku,template,product_id,variant_id,inventory_id,qty,price,last_seen)
     values($1,$2,$3,$4,$5,$6,$7,now()) on conflict(sku) do update set template=excluded.template,product_id=excluded.product_id,variant_id=excluded.variant_id,inventory_id=excluded.inventory_id,qty=excluded.qty,price=excluded.price,last_seen=now()`,
      [v.sku,t.name,p.id,x.id,inv,qty,v.price])
    stats.variants++
   }
   if(good.length&&p.status!=='published')await write(route,{status:'published'})
   stats.templates++
  }catch(e){stats.issues.push(t.name+' '+e.message)}
 }
 for(const p of products.filter(p=>p.metadata?.erp_template&&!templates.some(t=>t.name===p.metadata.erp_template))){
   if(p.status!=='draft')await write('products/'+p.id,{status:'draft'})
   for(const v of p.variants)await retire(p,v)
 }
 return stats
}
