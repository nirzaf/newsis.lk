import storefrontFiles from "./storefront-files.json"
import { z } from "@medusajs/framework/zod"
import { originalTokens, type Document, type Token, type Base, type Theme } from "./types"

const label = (length: number) => z.string().trim().max(length).regex(/^[^<>\u0000-\u0008\u000b-\u001f\u007f]*$/, "Use plain text only")
const key = z.string().regex(/^[a-zA-Z0-9_-]{1,96}$/)
const optionalId = key.or(z.literal("")).optional()
const ids = z.array(key).max(100).optional()
const color = z.string().regex(/^#[a-fA-F0-9]{6}$/, "Use a six-digit HEX colour")
const optionalColor = color.or(z.literal("")).optional()
const time = z.string().datetime({offset:true})
const bool = z.boolean().optional()
const int = (min:number, max:number) => z.number().int().min(min).max(max).optional()
const url = z.string().max(500).refine(raw => {
  if (!raw) return true
  if (!/^\/lk(?:\/|[?#]|$)/.test(raw) || /[\s<>\\\u0000-\u001f]/.test(raw)) return false
  try {
    const decoded = decodeURIComponent(raw)
    return !/\\|\/\/|[\0-\x1f]|(?:^|\/)\.\.?(?:\/|$)/.test(decoded)
      && /^\/lk(?:\/|$)/.test(new URL(raw, "https://newsis.lk").pathname)
  } catch { return false }
}, "Choose a local /lk/ destination").optional()
const storefrontUrls = new Set(storefrontFiles.map(file => file.url))
function media(video: boolean) {
  return z.string().max(500).refine(raw => {
    if (!raw) return true
    if (raw.startsWith("/assets/")) return storefrontUrls.has(raw) && video === /\.(mp4|webm)$/i.test(raw)
    if (raw.includes("..") || /[^\w./:-]/.test(raw)) return false
    const valid = /^(\/(hero|images)\/|https:\/\/api\.newsis\.lk\/static\/)[\w./-]+$/.test(raw)
      || (process.env.NODE_ENV !== "production" && /^http:\/\/(localhost|127\.0\.0\.1):9000\/static\/[\w./-]+$/.test(raw))
    return valid && (video ? /\.(mp4|webm)$/i : /\.(jpe?g|png|webp|avif)$/i).test(raw)
  }, "Choose a supported file from the media library")
}
const image = media(false).optional()
const video = media(true).optional()
const locations = z.array(z.enum(["home","store","product","category","cart","checkout","offers","header"])).min(1).max(8).optional()
const base = {
  id:key, name:label(140).min(1), enabled:z.boolean(), archived:bool, priority:int(-10000,10000),
  startsAt:time.or(z.literal("")).optional(), endsAt:time.or(z.literal("")).optional(), seasonalId:optionalId,
}
const content = {
  ...base, title:label(180).min(1), subtitle:label(240).optional(), description:label(1800).optional(),
  badge:label(80).optional(), cta:label(72).optional(), href:url, image, alt:label(220).optional(),
  background:optionalColor, color:optionalColor, productIds:ids, categoryIds:ids, mobile:bool,
}
const heroes = z.strictObject({
  ...content, mobileImage:image, video, mobileVideo:video, poster:image, fallback:image,
  align:z.enum(["left","center","right"]).optional(),position:z.enum(["top","center","bottom"]).optional(),
  overlay:optionalColor,opacity:int(0,100),focalX:int(0,100),focalY:int(0,100),duration:int(0,120),
  transition:z.enum(["fade","slide","none"]).optional(),autoPlay:bool,muted:bool,loop:bool,controls:bool,
  mobilePlayback:bool,original:z.enum(["rose","earth"]).optional(),
})
const offers = z.strictObject({...content,flash:z.boolean(),promotionId:optionalId,terms:label(3000).optional(),locations,featured:bool,popup:bool})
const announcements = z.strictObject({
  ...content,kind:z.enum(["info","promotion","success","warning","important","urgent"]).optional(),
  style:z.enum(["static","rotate","ticker","slide","fade","countdown","alert"]).optional(),
  icon:label(48).optional(),coupon:label(80).optional(),locations,interval:int(2,300),sticky:bool,
  dismissHours:int(0,8760),desktop:bool,audience:z.enum(["all","guest","customer"]).optional(),
})
const sections = z.strictObject({
  ...content,kind:z.enum(["hero","categories","favourites","featured","bestsellers","new","offers","flash",
    "collections","testimonials","tips","gallery","newsletter","image","video"]),
  layout:z.enum(["grid","carousel"]).optional(),limit:int(1,100),video,poster:image,images:z.array(media(false)).max(32).optional(),
})
const tokens = z.strictObject(Object.fromEntries(Object.keys(originalTokens).map(key => [key,color.optional()])))
const themes = z.strictObject({
  ...base,tokens,logo:image,mobileLogo:image,favicon:image,buttonRadius:int(0,200),cardRadius:int(0,200),
  sectionGap:int(0,200),bannerGap:int(0,200),motion:bool,font:z.enum(["default","system","serif"]).optional(),
})
const seasonals = z.strictObject({...base,preset:label(90).optional(),themeId:optionalId,
  effect:z.enum(["none","christmas","newyear"]).optional(),animation:bool,productIds:ids})
const fields = z.strictObject({
  heroes:z.array(heroes).max(60),offers:z.array(offers).max(120),announcements:z.array(announcements).max(80),
  themes:z.array(themes).max(50),seasonals:z.array(seasonals).max(80),sections:z.array(sections).max(80),
  seasonalEnabled:z.boolean(),
})

const pairs: [Token,Token][] = [
  ["text","background"],["muted","background"],["text","surface"],["link","background"],["hover","background"],
  ["nav","header"],["footerText","footer"],["buttonText","button"],["buttonText","buttonHover"],
  ["buttonText","cart"],["buttonText","checkout"],["price","card"],["salePrice","card"],
  ["badgeText","badge"],["announcementText","announcement"],["flashText","flash"],["text","category"],
]
function luminance(hex:string) {
  const [r,g,b] = [1,3,5].map(i => parseInt(hex.slice(i,i+2),16)/255)
    .map(v => v <= .04045 ? v/12.92 : ((v+.055)/1.055)**2.4)
  return .2126*r+.7152*g+.0722*b
}
function readable(fg:string,bg:string) {
  const [a,b] = [luminance(fg),luminance(bg)]
  return (Math.max(a,b)+.05)/(Math.min(a,b)+.05) >= 4.5
}

export const collections = ["heroes","offers","announcements","seasonals","sections","themes"] as const
export const documentSchema = fields.superRefine((value, ctx) => {
  const doc:Document = value
  for (const group of collections) {
    const seen = new Set<string>()
    doc[group].forEach((item, index) => {
      const fail = (message:string) => ctx.addIssue({code:"custom",path:[group,index],message:item.name+" — "+message})
      if (seen.has(item.id)) fail("Duplicate identifier")
      seen.add(item.id)
      if (item.startsAt && item.endsAt && Date.parse(item.startsAt)>=Date.parse(item.endsAt)) fail("End must follow start")
      if (item.seasonalId && (group==="seasonals" || !doc.seasonals.some(s=>s.id===item.seasonalId))) fail("Select an existing season")
      if ("themeId" in item && item.themeId && !doc.themes.some(t=>t.id===item.themeId)) fail("Select an existing theme")
      if ("color" in item && item.color && item.background && !readable(item.color,item.background)) fail("Increase contrast to at least 4.5:1")
      if ("tokens" in item) {
        const palette = {...originalTokens,...item.tokens}
        for (const [fg,bg] of pairs) if (!readable(palette[fg],palette[bg])) fail("Increase "+fg+" contrast on "+bg+" to 4.5:1")
      }
      if ("style" in item && item.style === "countdown" && !item.endsAt) fail("Countdown requires an end")
      if ("desktop" in item && item.desktop===false && item.mobile===false) fail("Enable desktop or mobile")
      if ("flash" in item && item.flash && (!item.startsAt || !item.endsAt)) fail("Flash sales require a start and end")
    })
  }
})
export const changeSchema = z.strictObject({
  revision:z.number().int().nonnegative(),
  action:z.enum(["save","publish","schedule","unpublish","cancel","rollback"]),
  document:documentSchema.optional(),when:time.optional(),target:z.number().int().nonnegative().optional(),
  reason:label(400).optional(),
})
export type Change = z.infer<typeof changeSchema>
export const previewSchema = z.strictObject({document:documentSchema,when:time.optional()})
export const grantSchema = z.strictObject({revision:z.number().int().nonnegative(),subject:key,
  role:z.enum(["admin","manager","editor","viewer","none"])})
export type Grant = z.infer<typeof grantSchema>

export const start = (item:Base) => item.startsAt ? Date.parse(item.startsAt) : -Infinity
export const end = (item:Base) => item.endsAt ? Date.parse(item.endsAt) : Infinity
export const enabled = (item:Base) => item.enabled && !item.archived
export const active = (item:Base, now:number) => enabled(item) && start(item) <= now && now < end(item)
export function priority(a: Base,b: Base) {return (b.priority || 0) - (a.priority || 0)}

export function publicationProblem(doc: Document): string | undefined {
  const overlap = (a: Base,b: Base) => (a.priority||0)===(b.priority||0) && start(a)<end(b) && start(b)<end(a)
  const standalone = (t:Theme) => !t.seasonalId && !doc.seasonals.some(s=>s.themeId===t.id)
  for(const list of [doc.themes.filter(standalone),doc.seasonals]) {
    const live = list.filter(enabled)
    for(const [i,a] of live.entries()) {
      if (live.slice(i+1).some(b=>overlap(a,b))) return a.name+" overlaps another theme or season. Choose distinct priorities or times."
    }
  }
  for(const item of doc.heroes.filter(enabled)) {
    if (!(item.image || item.poster || item.fallback)) return item.name+" needs an image or fallback."
    if (!item.alt?.trim()) return item.name+" needs alternative text."
    if (item.autoPlay && item.muted===false) return item.name+" must be muted for autoplay."
  }
  for(const item of doc.offers.filter(enabled)) {
    if (item.flash && !item.promotionId) return item.name+" needs a linked Medusa promotion."
    if (item.popup && item.image && !item.alt?.trim()) return item.name+" needs alternative text for its pop-up artwork."
  }
}
