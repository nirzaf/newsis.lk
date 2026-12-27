// Local disposable databases only. The operator bootstrap runs while there is exactly one synthetic user.
const flows=require("@medusajs/medusa/core-flows"), fs=require("node:fs"), crypto=require("node:crypto")
exports.default=async function({container:c}){
if(new URL(process.env.DATABASE_URL).host!=="127.0.0.1:55749"||process.env.NEWSIS_CENTRE_LOCAL!=="1")throw Error("isolated only")
const run=async(k,input)=>(await flows[k](c).run({input})).result
const get=async(entity,fields=['id'])=>(await c.resolve('query').graph({entity,fields})).data[0]
const auth=c.resolve("auth")
const priv=process.env.NEWSIS_TEST_FIXTURE
if(!priv||!require("node:path").isAbsolute(priv)||priv.startsWith(process.cwd()+"/")||
   new URL(process.env.DATABASE_URL).pathname!=="/isolated"||process.env.NODE_ENV==="production"||
   process.env.NEWSIS_MAIL_TOKEN||process.env.NEWSIS_SMS_ERP_TOKEN)throw Error("Use a private external file and a disposable test database")
const db=fs.existsSync(priv)?JSON.parse(fs.readFileSync(priv)):{password:crypto.randomBytes(24).toString("hex")}
const save=()=>fs.writeFileSync(priv,JSON.stringify(db),{mode:0o600})
if(!fs.existsSync(priv)&&await get("user"))throw Error("Use a fresh disposable database")
save()
for(const role of ["admin","manager","viewer","editor","outside"]){
 const email=role+"@centre.invalid"
 if(!db[role]){
 const [user]=await run("createUsersWorkflow",{users:[{email}]})
 const {authIdentity,error}=await auth.register("emailpass",{body:{email,password:db.password}})
 if(error) throw Error("register")
 await auth.updateAuthIdentities({id:authIdentity.id,app_metadata:{user_id:user.id}})
 db[role]=user.id;save()
 }
 if(role==="admin")await require(process.cwd()+"/src/scripts/initialise-storefront").default({container:c})
}
const s=await get("sales_channel")||(await run("createSalesChannelsWorkflow",{salesChannelsData:[{name:"Test shop"}]}))[0]
const shop=await get("store")||await c.resolve("store").createStores({name:"Test shop",supported_currencies:[{currency_code:"lkr",is_default:true}],default_sales_channel_id:s.id})
if(!db.pub){
const [pub]=await run("createApiKeysWorkflow",{api_keys:[{type:"publishable",title:"Local",created_by:db.admin}]})
await run("linkSalesChannelsToApiKeyWorkflow",{id:pub.id,add:[s.id]}); db.pub=pub.token; save()
}
const region=await get("region")||(await run("createRegionsWorkflow",{regions:[{name:"Sri Lanka",currency_code:"lkr",countries:["lk"],payment_providers:["pp_system_default"]}]}))[0]
db.region=region.id;save()
const profile=await get("shipping_profile")||(await run("createShippingProfilesWorkflow",{data:[{name:"Local",type:"default"}]}))[0]
let loc=await get("stock_location")
if(!loc){
loc=(await run("createStockLocationsWorkflow",{locations:[{name:"Local",address:{country_code:"lk",address_1:"Test"}}]}))[0]
await run("linkSalesChannelsToStockLocationWorkflow",{id:loc.id,add:[s.id]})
await c.resolve("link").create({stock_location:{stock_location_id:loc.id},fulfillment:{fulfillment_provider_id:"manual_manual"}})
}
if(!await get("fulfillment_set"))await run("createLocationFulfillmentSetWorkflow",{location_id:loc.id,fulfillment_set_data:{name:"Local",type:"shipping"}})
const set=await get("fulfillment_set")
if(!await get("service_zone"))await run("createServiceZonesWorkflow",{data:[{name:"Local",fulfillment_set_id:set.id,geo_zones:[{type:"country",country_code:"lk"}]}]})
const zone=await get("service_zone")
if(!await get("shipping_option"))await run("createShippingOptionsWorkflow",[{name:"Test delivery",service_zone_id:zone.id,shipping_profile_id:profile.id,provider_id:"manual_manual",type:{label:"Standard",description:"Normal",code:"standard"},price_type:"flat",prices:[{currency_code:"lkr",amount:350}],rules:[{attribute:"enabled_in_store",operator:"eq",value:"true"},{attribute:"is_return",operator:"eq",value:"false"}]}])
if(!await get("product"))await run("createProductsWorkflow",{products:[{title:"Test Hair Tonic",handle:"test-hair-tonic",status:"published",
  thumbnail:"http://localhost:9000/static/tonic.jpg",images:[{url:"http://localhost:9000/static/tonic.jpg"}],shipping_profile_id:profile.id,sales_channels:[{id:s.id}],options:[{title:"Volume",values:["350 ml"]}],variants:[{title:"350 ml",options:{Volume:"350 ml"},sku:"QA001",manage_inventory:true,prices:[{currency_code:"lkr",amount:1000}]}]}]})
const v=await get("product_variant",["id","product_id","inventory_items.inventory_item_id"])
db.variant=v.id;db.product=v.product_id;save()
if(!await get("inventory_level"))await run("createInventoryLevelsWorkflow",{inventory_levels:[{inventory_item_id:v.inventory_items[0].inventory_item_id,location_id:loc.id,stocked_quantity:27}]})
console.log("Local fixture ready")
}
