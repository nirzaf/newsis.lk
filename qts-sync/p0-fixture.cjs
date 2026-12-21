// Run with medusa exec only on the internal, disposable P0 network.
const flows = require("@medusajs/medusa/core-flows")
const fs = require("node:fs")
exports.default = async function({container}) {
  if (new URL(process.env.DATABASE_URL).hostname !== "pg" || process.env.P0_FIXTURE !== "isolated") throw Error("Wrong fixture")
  const one=async(entity,fields=['id'],filters={})=>{
    const {data}=await container.resolve('query').graph({entity,fields,filters})
    if(data.length!==1) throw Error(entity+' fixture mismatch')
    return data[0]
  }
  const user=await one('user')
  const run=async(name,input)=>(await flows[name](container).run({input})).result
  if(process.env.P0_CAPTURE){
    await run('capturePaymentWorkflow',{payment_id:process.env.P0_CAPTURE,captured_by:user.id})
    return
  }
  const loc=await one('stock_location')
  const region=await one('region')
  const profile=await one('shipping_profile')
  const variant=await one('product_variant',['id','inventory_items.inventory_item_id'],{sku:'N045'})
  const ids={location:loc.id,region:region.id,variant:variant.id,inventory:variant.inventory_items[0].inventory_item_id}
  if (!fs.existsSync('tools/context.json')){
    const [admin,pub]=await run('createApiKeysWorkflow',{api_keys:['secret','publishable'].map(type=>({type,title:'P0 disposable',created_by:user.id}))})
    await run('linkSalesChannelsToApiKeyWorkflow',{id:pub.id,add:[(await one('sales_channel')).id]})
    fs.writeFileSync('tools/context.json',JSON.stringify({...ids,admin:admin.token,pub:pub.token}),{mode:0o600})
  }
  await run('updateRegionsWorkflow',{selector:{id:region.id},update:{payment_providers:['pp_system_default']}})
  if(!process.env.P0_RESUME){
    await container.resolve('link').create({stock_location:{stock_location_id:loc.id},fulfillment:{fulfillment_provider_id:'manual_manual'}})
    await run('createLocationFulfillmentSetWorkflow',{location_id:loc.id,fulfillment_set_data:{name:'P0',type:'shipping'}})
  }
  const set=await one('fulfillment_set')
  if(!process.env.P0_ZONE)await run('createServiceZonesWorkflow',{data:[{name:'Local',fulfillment_set_id:set.id,geo_zones:[{type:'country',country_code:'lk'}]}]})
  const zone=await one('service_zone')
  await run('createShippingOptionsWorkflow',[{name:'Test delivery',service_zone_id:zone.id,shipping_profile_id:profile.id,provider_id:'manual_manual',type:{label:'Standard',description:'Normal',code:'standard'},price_type:'flat',prices:[{currency_code:'lkr',amount:0}],rules:[{attribute:'enabled_in_store',operator:'eq',value:'true'},{attribute:'is_return',operator:'eq',value:'false'}]}])
}
