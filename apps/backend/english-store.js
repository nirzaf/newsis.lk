const {updateStoresWorkflow}=require('@medusajs/medusa/core-flows')
exports.default=async function({container}){
 const {data:[store]}=await container.resolve("query").graph({entity:"store",fields:["id","name"]})
 if(store.name!=="QTS Commerce") throw Error("unexpected store")
 await updateStoresWorkflow(container).run({input:{selector:{id:store.id},update:{supported_locales:[{locale_code:"en-US"},{locale_code:"en-GB"}]}}})
}
