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
 if(!r.ok){
   const data=await r.json().catch(()=>({}))
   throw Error(path.split('?')[0]+' '+r.status+' '+String(data.message||data.exc_type||'').slice(0,220))
 }
 return r.json()
}
export async function erp(dt,fields,filters={}){
 const rows:any[]=[]
 for(let start=0;;start+=100){
   const q=new URLSearchParams({fields:JSON.stringify(fields.split(' ')),filters:JSON.stringify(filters),
     limit_start:String(start),limit_page_length:'100',order_by:'name asc'})
   const {data}=await request('http://erpnext-frontend-1:8080/api/resource/',encodeURIComponent(dt)+'?'+q,erpHeaders)
   if(!Array.isArray(data))throw Error('Invalid ERP response')
   rows.push(...data)
   if(data.length<100)return rows
 }
}
export function admin(path,body?){return request('http://medusa-app-1:9000/admin/',path,adminHeaders,body)}
export async function list(path,fields){
 const rows:any[]=[]
 for(let offset=0;;offset+=100){
   const result=await admin(path+'?'+new URLSearchParams({fields,offset:String(offset),limit:'100'}))
   const page=result[path.replaceAll('-','_')]
   if(!Array.isArray(page))throw Error('Invalid '+path+' response')
   rows.push(...page)
   if(rows.length>=result.count||page.length===0)return rows
 }
}
