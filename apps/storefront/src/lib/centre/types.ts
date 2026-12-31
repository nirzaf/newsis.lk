// The storefront is a separate Docker build. Keep the two contracts identical.
export type Role = "admin" | "manager" | "editor" | "viewer"
export type Location = "home" | "store" | "product" | "category" | "cart" | "checkout" | "offers" | "header"
export interface Base {
  id: string
  name: string
  enabled: boolean
  archived?: boolean
  priority?: number
  startsAt?: string
  endsAt?: string
  seasonalId?: string
}
export interface Content extends Base {
  title: string
  subtitle?: string
  description?: string
  badge?: string
  cta?: string
  href?: string
  image?: string
  alt?: string
  background?: string
  color?: string
  productIds?: string[]
  categoryIds?: string[]
  mobile?: boolean
}
export interface Hero extends Content {
  mobileImage?: string
  video?: string
  mobileVideo?: string
  poster?: string
  fallback?: string
  align?: "left" | "center" | "right"
  position?: "top" | "center" | "bottom"
  overlay?: string
  opacity?: number
  focalX?: number
  focalY?: number
  duration?: number
  transition?: "fade" | "slide" | "none"
  autoPlay?: boolean
  muted?: boolean
  loop?: boolean
  controls?: boolean
  mobilePlayback?: boolean
  original?: "rose" | "earth"
}
export interface Deal {
  code: string
  automatic: boolean
  kind: "percentage" | "fixed" | "other"
  value?: number
  label: string
  prices?: {productId:string;title:string;handle:string;original:number;price:number;thumbnail?:string;stock?:number}[]
}
export interface Offer extends Content {
  flash: boolean
  promotionId?: string
  terms?: string
  locations?: Location[]
  featured?: boolean
  popup?: boolean
  deal?: Deal
}
export interface Announcement extends Content {
  kind?: "info" | "promotion" | "success" | "warning" | "important" | "urgent"
  style?: "static" | "rotate" | "ticker" | "slide" | "fade" | "countdown" | "alert"
  icon?: string
  coupon?: string
  locations?: Location[]
  interval?: number
  sticky?: boolean
  dismissHours?: number
  desktop?: boolean
  audience?: "all" | "guest" | "customer"
}
export interface Section extends Content {
  kind: string
  layout?: "grid" | "carousel"
  limit?: number
  video?: string
  poster?: string
  images?: string[]
}
export const originalTokens = {
  primary:"#522044",secondary:"#883763",accent:"#883763",background:"#ffffff",surface:"#faf4f8",
  text:"#271d26",muted:"#625a63",border:"#e6e0e5",link:"#522044",hover:"#883763",
  header:"#ffffff",nav:"#271d26",footer:"#522044",footerText:"#ffffff",
  button:"#522044",buttonText:"#ffffff",buttonHover:"#883763",card:"#ffffff",
  price:"#271d26",salePrice:"#883763",badge:"#522044",badgeText:"#ffffff",
  cart:"#522044",checkout:"#522044",announcement:"#522044",announcementText:"#ffffff",
  flash:"#faf4f8",flashText:"#271d26",category:"#ffffff",mist:"#f4f5f8",
}
export type Token = keyof typeof originalTokens
export interface Theme extends Base {
  tokens: Partial<Record<Token,string>>
  logo?: string
  mobileLogo?: string
  favicon?: string
  buttonRadius?: number
  cardRadius?: number
  sectionGap?: number
  bannerGap?: number
  motion?: boolean
  font?: "default" | "system" | "serif"
}
export interface Seasonal extends Base {
  preset?: string
  themeId?: string
  effect?: "none" | "christmas" | "newyear"
  animation?: boolean
  productIds?: string[]
}
export interface Asset {
  id:string
  url:string
  name:string
  alt:string
  mime:string
  thumbnail?:string
  poster?:string
  mobile?:string
  focalX?:number
  focalY?:number
}
export interface Document {
  heroes: Hero[]
  offers: Offer[]
  announcements: Announcement[]
  themes: Theme[]
  seasonals: Seasonal[]
  sections: Section[]
  seasonalEnabled: boolean
}
export interface History {revision:number;actor:string;createdAt:string;action:string;reason:string}
export interface AdminState {
  revision:number
  role:Role
  now:number
  draft:Document
  live:Document
  scheduledAt?:string
  history:History[]
}
export interface Snapshot {now:number;revision:number;next?:number;document:Document}

export function defaultDocument(): Document {
  return {
    heroes: [
      {id:"rose",name:"Rose Hair Tonic",original:"rose",enabled:true,title:"Rose",subtitle:"Hair Tonic",
        badge:"The hair care collection",description:"A fragrant rose tonic for your daily scalp massage.",
        image:"/hero/rose-desktop.jpg",mobileImage:"/hero/rose-mobile.jpg",video:"/hero/rose-desktop.mp4",
        mobileVideo:"/hero/rose-mobile.mp4",alt:"Rose Hair Tonic",cta:"Shop now",href:"/lk/products/rose-tonic",
        autoPlay:true,muted:true,loop:true,controls:true,mobilePlayback:true},
      {id:"earth",name:"Earth Shaving Gel",original:"earth",enabled:true,title:"Earth",subtitle:"Shaving Gel",
        badge:"The shaving collection",description:"A clear gel for a smooth, precise shave.",
        image:"/images/earth.jpg",alt:"Earth Shaving Gel",cta:"Shop now",href:"/lk/products/shaving-gel-earth"},
    ],
    offers:[],announcements:[],themes:[],seasonals:[],seasonalEnabled:true,
    sections: [
      {id:"hero",name:"Hero carousel",kind:"hero",title:"Featured products",enabled:true},
      {id:"categories",name:"Shop by category",kind:"categories",title:"Shop by category",enabled:true},
      {id:"favourites",name:"Daily favourites",kind:"favourites",title:"Daily favourites",enabled:true},
      {id:"featured",name:"Featured collections",kind:"featured",title:"Featured collections",enabled:true},
      {id:"tips",name:"Grooming tips",kind:"tips",title:"Everyday grooming",subtitle:"The Newsis Journal",
        description:"From a closer shave to caring for your hair, explore our step-by-step guides.",
        image:"/images/range.jpg",alt:"Newsis personal care range",cta:"Read the guides",href:"/lk/blog",enabled:true},
      {id:"offers",name:"Special offers",kind:"offers",title:"Special offers",enabled:true},
      {id:"flash",name:"Flash sales",kind:"flash",title:"Flash sales",enabled:true},
    ],
  }
}
