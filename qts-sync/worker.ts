import pg from 'pg'
import {begin, emit, enabled} from './telemetry.ts'
import {Queue,Worker} from 'bullmq'
import {Redis} from 'ioredis'
import Fastify from 'fastify'
import {createHmac,timingSafeEqual} from 'node:crypto'
import {secret} from './api.ts'
import {reconcile} from './sync.ts'
const db=new pg.Pool({max:4,connectionTimeoutMillis:7000})
await db.query(`create table if not exists runs(id bigserial primary key,reason text,started timestamptz default now(),finished timestamptz,ok boolean,report jsonb);
create table if not exists mappings(sku text primary key,template text,product_id text,variant_id text,inventory_id text,qty numeric,price numeric,last_seen timestamptz);
create table if not exists changes(id bigserial primary key,run_id bigint references runs(id) on delete cascade,path text,fields text[],at timestamptz default now());`)
const connection={host:'queue',port:6379}
// Keep application keys and transactions independent of BullMQ's queue client.
const redis=new Redis({...connection,maxRetriesPerRequest:2})
redis.on('error',e=>console.error(e.message))
const queue=new Queue('catalog',{connection,defaultJobOptions:{attempts:4,backoff:{type:'exponential',delay:10000},removeOnComplete:100,removeOnFail:250}})
const schedule=reason=>queue.add(reason,{},reason==='webhook'?{delay:2500,deduplication:{id:'events',ttl:2000}}:{})
const worker=new Worker('catalog',async job=>{
 const client=await db.connect()
 try{
  await client.query('select pg_advisory_lock(810017)')
  const {rows:[{id}]}=await client.query('insert into runs(reason) values($1) returning id',[job.name])
  let report
  try{
    const snapshot=await redis.get('qts:projection')
    if(!snapshot)throw Error('Order reconciliation missing or stale')
    const projection=JSON.parse(snapshot)
    report=await reconcile(client,id,projection,async()=>{
      if(await redis.get('qts:projection')!==snapshot)throw Error('Order state changed, retry')
    })
    if(projection.errors)report.issues.push('Review QTS Sync Record exceptions: '+projection.errors)
  }
  catch(e){report={issues:[e.message]}}
  const ok=report.issues.length===0
  await client.query('update runs set finished=now(),ok=$2,report=$3 where id=$1',[id,ok,report])
  if(enabled && report.variants !== undefined){
   emit('sync-bridge','product',ok?200:500,report.variants)
   emit('sync-bridge','inventory',ok?200:500,report.stock)
  }
  console.log(JSON.stringify({id,reason:job.name,...report,issues:report.issues.slice(0,3)}))
  if(!ok)throw Error('Reconciliation needs attention: '+id)
  await client.query("delete from runs where started < now()-interval '90 days'")
 }finally{try{await client.query('select pg_advisory_unlock(810017)')}finally{client.release()}}
},{connection,concurrency:1})
if(enabled){
 worker.on('active',job=>{
  emit('sync-bridge','queue_age',200,Math.max(0,Date.now()-job.timestamp)/1000)
  if(job.attemptsMade)emit('sync-bridge','retry',200,job.attemptsMade)
 })
 worker.on('completed',()=>emit('sync-bridge','catalog',200))
 worker.on('failed',()=>emit('sync-bridge','catalog',500))
 worker.on('error',()=>emit('infrastructure','worker',503))
 setInterval(()=>void queue.getWaitingCount().then(n=>emit('sync-bridge','queue_depth',200,n))
   .catch(()=>emit('sync-bridge','redis',503)),60000).unref()
 const monitor=new pg.Pool({max:1,connectionTimeoutMillis:2000,statement_timeout:1500,query_timeout:2000})
 monitor.on('error',()=>emit('infrastructure','postgres',503))
 setInterval(async()=>{
  const span=begin()
  try{
   const {rows:[stats]}=await monitor.query(`select count(*) as connections,
    count(*) filter (where state='active' and query_start<now()-interval '5 seconds') as slow
    from pg_stat_activity where datname=current_database()`)
   emit('infrastructure','postgres',200,Number(stats.connections),span)
   emit('infrastructure','slow_query',200,Number(stats.slow))
  }catch{emit('infrastructure','postgres',503,0,span)}
 },60000).unref()
}
worker.on('error',e=>console.error(e.message))
worker.on('failed',(_,e)=>console.error(e.message))
const api=Fastify({bodyLimit:8192})
api.removeAllContentTypeParsers()
api.addContentTypeParser('*',{parseAs:'buffer'},(_,body,done)=>done(null,body))
const hook=secret('hook')
// Private wake-up only. No payload or request parameter can select a document.
// Hints only. The ERP process fetches the actual task from authenticated Medusa.
api.post('/catalogue-changed', async (_,reply)=>{
 await redis.multi().lpush('qts:catalogue-wake','1').ltrim('qts:catalogue-wake',0,0).exec()
 return reply.code(202).send()
})
api.post('/catalogue-saved', async (_,reply)=>{
 await schedule('webhook')
 return reply.code(202).send()
})
api.post('/orders-changed',async(_,reply)=>{
 const span=begin(String(_.headers.traceparent||''))
 if(span)reply.raw.once('finish',()=>emit('sync-bridge','subscriber',reply.statusCode,0,span))
 await redis.multi().del('qts:projection').lpush('qts:wake','1').ltrim('qts:wake',0,0).exec()
 return reply.code(202).send()
})
api.post('/events',async(req,reply)=>{
 const sig=Buffer.from(String(req.headers['x-frappe-webhook-signature']||''),'base64')
 const expected=createHmac('sha256',hook).update(req.body as Buffer).digest()
 if(sig.length!==expected.length||!timingSafeEqual(sig,expected))return reply.code(401).send()
 await schedule('webhook')
 return reply.code(202).send({queued:true})
})
api.get('/health',async(_,reply)=>{
 const {rows:[r]}=await db.query("select ok,finished,finished>now()-interval '12 minutes' recent from runs where finished is not null order by id desc limit 1")
 if(!r?.ok||!r.recent)reply.code(503)
 return r||{ok:false}
})
await api.listen({host:'0.0.0.0',port:3100})
await queue.upsertJobScheduler('five-minutes',{every:300000},{name:'scheduled',data:{}})
await schedule('startup')
process.on('SIGTERM',async()=>{await api.close();await worker.close();await queue.close();redis.disconnect();await db.end()})
