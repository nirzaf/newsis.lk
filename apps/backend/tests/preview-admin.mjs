// Loopback-only visual fixture. No upstream, credentials, storage or write endpoints.
import { createServer } from "node:http"
import { readFileSync, existsSync } from "node:fs"
import { resolve, extname, basename } from "node:path"

const root = resolve(process.argv[2] || ".medusa/server/public/admin")
const user = { id:"user_demo", email:"preview@example.invalid", first_name:"Local", last_name:"Preview", metadata:{} }
const store = { id:"store_demo", name:"QTS Commerce", supported_currencies:[{currency_code:"lkr",is_default:true}], supported_locales:[], metadata:{} }
const time = "2026-12-21T09:30:00.000Z"
const orders = ["pending","completed","canceled"].map((status,i)=>({
  id:"order_demo_"+i, display_id:103-i, status, email:"sample"+i+"@example.invalid", created_at:time,
  updated_at:time, currency_code:"lkr", total:[3250,1500,950][i], items:[],shipping_methods:[],
  payment_status:["authorized","captured","canceled"][i],fulfillment_status:["not_fulfilled","delivered","canceled"][i],
  shipping_address:{first_name:["Maya","Sam","Alex"][i],last_name:"Demo",country_code:"lk",city:"Colombo"},
  sales_channel:{name:"Online store"},summary:{},payment_collections:[],fulfillments:[]
}))
const types={".html":"text/html",".js":"text/javascript",".css":"text/css",".svg":"image/svg+xml",".ttf":"font/ttf",".woff2":"font/woff2",".png":"image/png"}
const port = 4285
createServer((req,res)=>{
  res.setHeader("Content-Security-Policy","default-src 'self'; connect-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; font-src 'self' data:; frame-ancestors 'none'")
  res.setHeader("Cache-Control","no-store")
  const send=(status,mime,value)=>{res.writeHead(status,{"Content-Type":mime});res.end(value)}
  const json=value=>send(200,"application/json",JSON.stringify(value))
  if(req.headers.host!=="127.0.0.1:"+port || req.method!=="GET")
    return send(403,"application/json",'{"message":"Local preview is read only"}')
  const path=new URL(req.url,"http://127.0.0.1").pathname
  if(path==="/"){res.writeHead(302,{Location:"/app/guides"});return res.end()}
  if(path==="/app/quadrate.png")return send(200,"image/png",readFileSync("quadrate.png"))
  if(path.startsWith("/app/assets/")){
    const file=resolve(root,"assets",basename(path))
    if(!types[extname(file)]||!existsSync(file))return send(404,"text/plain","Missing")
    return send(200,types[extname(file)],readFileSync(file))
  }
  if(path.startsWith("/app/")){
    const html=readFileSync(resolve(root,"index.html"),"utf8")
      .replace('href="data:,"','href="/app/quadrate.png"')
      .replace("<body>",'<body><div style="position:fixed;bottom:6px;right:12px;z-index:50;pointer-events:none;font:11px system-ui;background:#16377a;color:white;padding:4px 9px;border-radius:7px">Local preview · Sample data</div>')
    return send(200,"text/html; charset=utf-8",html)
  }
  if(path==="/admin/users/me")return json({user})
  if(path==="/admin/orders")return json({orders,count:orders.length,limit:20,offset:0})
  if(path.startsWith("/admin/orders/order_demo_"))return json({order:orders.find(o=>o.id===basename(path))})
  if(path==="/admin/stores")return json({stores:[store],count:1,limit:20,offset:0})
  if(path==="/admin/feature-flags")return json({feature_flags:{}})
  if(path.startsWith("/admin/")){
    const key=path.slice(7).replaceAll("-","_")
    return json({[key]:[],count:0,limit:20,offset:0})
  }
  send(404,"text/plain","No fixture")
}).listen(port,"127.0.0.1",()=>console.log("http://127.0.0.1:4285/app/guides"))
