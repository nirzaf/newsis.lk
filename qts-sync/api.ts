import { readFileSync } from 'node:fs'
export const secret=(name:string)=>readFileSync('/run/qts/'+name,'utf8').trim()
const keys=JSON.parse(secret('erp'))
const erpHeaders={Authorization:'token '+keys.api_key+':'+keys.api_secret,'X-Forwarded-Proto':'https'}
const adminHeaders={Authorization:'Basic '+Buffer.from(secret('qts')+':').toString('base64'),'Content-Type':'application/json'}
import {begin, emit} from './telemetry.ts'
async function request(base,path,headers,body?){
 const span=begin()
 const op=base.includes('erpnext-')?'erp_api':'commerce_api'
 const r=await fetch(base+path,{redirect:'error',headers:span?{...headers,traceparent:span.context}:headers,method:body?'POST':'GET',
   body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(25000)})
   .catch(error=>{emit('sync-bridge',op,503,0,span); throw error})
 emit('sync-bridge',op,r.status,0,span)
 if(op==='erp_api' && path.startsWith('Item%20Price?'))emit('sync-bridge','price',r.status,0,span)
 // These errors go to both the run history and the worker log. Never include
 // upstream messages or JSON parse errors, which can echo response content.
 const resource=path.split('?')[0].split('/')[0]
 if(!r.ok){
   await r.body?.cancel()
   throw Error(resource+' '+r.status)
 }
 try{return await r.json()}
 catch{throw Error('Invalid '+resource+' response')}
}
export async function erp(dt,fields,filters={}){
 const rows:any[]=[]
 const pages=new Set<string>()
 for(let start=0;;start+=100){
   const q=new URLSearchParams({fields:JSON.stringify(fields.split(' ')),filters:JSON.stringify(filters),
     limit_start:String(start),limit_page_length:'100',order_by:'name asc'})
   const {data}=await request('http://erpnext-frontend-1:8080/api/resource/',encodeURIComponent(dt)+'?'+q,erpHeaders)
   if(!Array.isArray(data)||data.length>100)throw Error('Invalid ERP response')
   // An Item may legitimately repeat across child attributes. Guard the
   // whole ordered page instead of treating each parent as unique.
   if(data.length===100){
     const signature=JSON.stringify(data)
     if(pages.has(signature))throw Error('Repeated ERP page')
     pages.add(signature)
   }
   rows.push(...data)
   if(data.length<100)return rows
 }
}
export function admin(path,body?){return request('http://medusa-app-1:9000/admin/',path,adminHeaders,body)}
export async function list(path,fields){
 const rows:any[]=[]
 const seen=new Set<string>()
 let count:number|undefined
 for(;;){
   const offset=rows.length
   const result=await admin(path+'?'+new URLSearchParams({fields,offset:String(offset),limit:'100'}))
   const page=result[path.replaceAll('-','_')]
   if(count===undefined)count=result.count
   if(!Number.isSafeInteger(count)||count!==result.count||!Array.isArray(page)||
      (result.offset!==undefined&&result.offset!==offset)||offset+page.length>result.count||
      (!page.length&&offset!==count))throw Error('Incomplete '+path+' response')
   for(const row of page){
     if(!row?.id||seen.has(row.id))throw Error('Unstable '+path+' response')
     seen.add(row.id)
     rows.push(row)
   }
   if(rows.length===count)return rows
 }
}
