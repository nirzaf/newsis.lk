const {createApiKeysWorkflow}=require('@medusajs/medusa/core-flows')
exports.default=async function({container}){
 const {data:users}=await container.resolve('query').graph({entity:'user',fields:['id']})
 if(users.length!==1)throw Error('Check administrator identity')
 const {result:[key]}=await createApiKeysWorkflow(container).run({input:{api_keys:[{type:'secret',title:'ERPNext catalog sync',created_by:users[0].id}]}})
 require('node:fs').writeFileSync('/tmp/qts-sync-token',key.token,{flag:'wx',mode:0o600})
}
