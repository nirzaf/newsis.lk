import { defineConfig } from "@medusajs/framework/utils"
const local = process.env.NEWSIS_CENTRE_LOCAL === "1" && process.env.NODE_ENV !== "production"
const url = local ? "http://localhost:9000" : "https://api.newsis.lk"
const admin = local ? url : "https://admin.newsis.lk"
const store = local ? "http://localhost:5194" : "https://newsis.lk,https://www.newsis.lk"
const redisUrl = process.env.REDIS_URL || "redis://redis:6379"
module.exports = defineConfig({
  admin: {backendUrl: url, path: "/app", maxUploadFileSize: 25_000_000},
  projectConfig: {
    databaseUrl: process.env.DATABASE_URL,
    databaseDriverOptions: {connection: {ssl: false}},
    redisUrl,
    http: {
      storeCors: store, adminCors: admin, authCors: admin + "," + store,
      jwtSecret: process.env.JWT_SECRET!, cookieSecret: process.env.COOKIE_SECRET!
    }
  },
  modules: [
    {resolve:"./src/modules/storefront"},
    {resolve:"./src/modules/centre-media"},
    ...(process.env.NEWSIS_MAIL_TOKEN ? [{
      resolve: "@medusajs/medusa/notification",
      options: { providers: [
        { resolve: "@medusajs/medusa/notification-local", id: "local", options: { channels: ["feed"] } },
        { resolve: "./src/modules/newsis-email", id: "newsis", options: { channels: ["email"] } }
      ] }
    }] : []),
    {resolve:"@medusajs/medusa/event-bus-redis",options:{redisUrl}},
    {resolve:"@medusajs/medusa/workflow-engine-redis",options:{redis:{url:redisUrl}}},
    {resolve:"@medusajs/medusa/locking",options:{providers:[{resolve:"@medusajs/medusa/locking-redis",id:"redis",is_default:true,options:{redisUrl}}]}},
    {resolve:"@medusajs/medusa/file",options:{providers:[{resolve:"@medusajs/medusa/file-local",id:"local",options:{upload_dir:"static",backend_url:url+"/static"}}]}}
  ]
})
