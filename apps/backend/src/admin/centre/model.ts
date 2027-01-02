import { originalTokens, type Base, type Document, type Theme, type Token } from "../../centre/types"

export const names = {
  heroes: "Hero banner", offers: "Promotional offer", flash: "Flash sale",
  announcements: "Announcement", themes: "Theme", seasonals: "Seasonal campaign", sections: "Homepage section",
}
export type Group = keyof typeof names
export type Area = Group | "overview" | "media" | "social" | "preview" | "history"
export type Key = Exclude<Group, "flash">
export type Entry = Document[Key][number]
export const groups = Object.keys(names) as Group[]
export const paths = {
  hero: "Hero carousel", categories: "Featured categories", favourites: "Daily favourites",
  featured: "Featured collections", bestsellers: "Best sellers", new: "New arrivals",
  offers: "Special offers", flash: "Flash sales", collections: "Product collections",
  testimonials: "Customer testimonials", tips: "Grooming tips", gallery: "Gallery",
  newsletter: "Newsletter", image: "Promotional image banner", video: "Video promotion",
}
export const seasons = ["Original Newsis", "New Year", "Sinhala and Tamil New Year", "Ramadan", "Eid",
  "Valentine’s Day", "Mother’s Day", "Father’s Day", "Black Friday", "Cyber Monday", "Christmas", "Custom"]
// Each design is a separate theme tied to its campaign and can be edited like any other.
const swatches: Record<string, [string, string, string]> = {
  "New Year": ["#232857", "#705312", "#faf6e6"],
  "Sinhala and Tamil New Year": ["#77201d", "#784602", "#fff5d9"],
  "Ramadan": ["#144d49", "#65532b", "#f1f8ef"],
  Eid: ["#183c60", "#156055", "#edf9f4"],
  "Valentine’s Day": ["#7e1536", "#8d3259", "#fff0f4"],
  "Mother’s Day": ["#5d3067", "#8d4168", "#fcf1fc"],
  "Father’s Day": ["#263e52", "#3b5e61", "#eef5f4"],
  "Black Friday": ["#171619", "#82203c", "#f6f3f5"],
  "Cyber Monday": ["#182c6c", "#503bab", "#f1f3ff"],
  Christmas: ["#164c38", "#942538", "#f6f9ee"],
}

export function seasonalTheme(preset: string, seasonalId: string, id: string): Theme {
  const [primary, secondary, surface] = swatches[preset] ?? [originalTokens.primary, originalTokens.secondary, originalTokens.surface]
  const tokens = preset === "Original Newsis" ? { ...originalTokens } : {
    ...originalTokens, primary, secondary, surface, accent: secondary, link: primary, hover: secondary,
    footer: primary, button: primary, buttonHover: secondary, salePrice: secondary, badge: secondary,
    cart: primary, checkout: primary, announcement: primary, flash: surface,
  }
  return { id, name: preset + " palette", enabled: true, seasonalId, tokens }
}

export const placements = {
  home: "Homepage", store: "Shop", product: "Product pages", category: "Category pages", cart: "Cart",
  checkout: "Checkout", offers: "Offers page", header: "Header",
}

export function create(group: Group): Entry {
  const base = { id: crypto.randomUUID(), name: "", enabled: true }
  const content = { ...base, title: "" }
  switch (group) {
    case "themes": return { ...base, name: "New theme", tokens: { ...originalTokens } }
    case "seasonals": return { ...base, preset: "Custom", effect: "none", animation: true }
    case "heroes": return { ...content, autoPlay: true, muted: true, loop: true, controls: true, mobilePlayback: true }
    case "sections": return { ...content, kind: "image", layout: "grid" }
    case "announcements": return { ...content, kind: "info", style: "static", locations: ["header"] }
    default: return { ...content, flash: group === "flash", locations: ["home", "offers"] }
  }
}

export function rows(doc: Document, group: Group): Entry[] {
  if (group === "flash" || group === "offers") return doc.offers.filter(o => o.flash === (group === "flash"))
  return doc[group]
}

export function upsert(doc: Document, group: Group, entry: Entry): Document {
  const key = group === "flash" ? "offers" : group
  const list: Entry[] = [...doc[key]]
  const index = list.findIndex(row => row.id === entry.id)
  if (index < 0) list.push(entry)
  else list[index] = entry
  return { ...doc, [key]: list }
}

// Preserve hidden rows and the other kind of offer in their existing slots.
export function reorder(doc: Document, group: Group, from: string, to: string): Document {
  const list = rows(doc, group).filter(row => !row.archived)
  const i = list.findIndex(row => row.id === from)
  const j = list.findIndex(row => row.id === to)
  if (i < 0 || j < 0 || i === j) return doc
  list.splice(j, 0, list.splice(i, 1)[0])
  const ids = new Set(list.map(row => row.id))
  const key = group === "flash" ? "offers" : group
  let index = 0
  return { ...doc, [key]: doc[key].map(row => ids.has(row.id) ? list[index++] : row) }
}

export function forRequest(doc: Document): Document {
  return { ...doc, offers: doc.offers.map(({ deal, ...offer }) => offer) }
}

// PostgreSQL JSON columns can return object keys in a different order.
export function same(a: unknown, b: unknown) {
  const stable = (value: unknown) => JSON.stringify(value, (key, v) =>
    key === "deal" ? undefined : v && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(Object.keys(v).sort().map(k => [k, v[k]])) : v)
  return stable(a) === stable(b)
}

export function differences(before: Document, after: Document) {
  const changes: string[] = []
  if (before.seasonalEnabled !== after.seasonalEnabled) changes.push("Seasonal effects")
  for (const group of groups) {
    if (!same(rows(before, group), rows(after, group))) changes.push(names[group])
  }
  return changes
}

export function toColombo(iso?: string) {
  return iso ? new Date(Date.parse(iso) + 330 * 60000).toISOString().slice(0, 16) : ""
}
export function fromColombo(value: string) {
  const ms = Date.parse(value + "+05:30")
  return Number.isFinite(ms) ? new Date(ms).toISOString() : undefined
}
export const dateLabel = (instant?: string | number) => instant == null || instant === "" ? "Open" :
  new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Colombo", dateStyle: "medium", timeStyle: "short" }).format(new Date(instant))

export const statuses = { Published: "green", Draft: "purple", Scheduled: "blue", Paused: "grey", Expired: "orange", Archived: "grey", Standby: "grey" } as const
const byPriority = (a: Base, b: Base) => (b.priority || 0) - (a.priority || 0)
const available = (item: Base, now: number) => item.enabled && !item.archived &&
  (!item.startsAt || Date.parse(item.startsAt) <= now) && (!item.endsAt || Date.parse(item.endsAt) > now)

// Mirror the scheduling rules without importing the server-only Medusa schema into the dashboard.
export function campaignWindow(item: Entry, doc: Document, now: number) {
  const activeSeason = doc.seasonalEnabled ? doc.seasonals.filter(s => available(s, now)).sort(byPriority)[0] : undefined
  const linked = doc.seasonals.find(s => item.seasonalId === s.id)
  const assigned = "tokens" in item ? doc.seasonals.filter(s => s.themeId === item.id) : []
  const season = linked ?? assigned.find(s => s === activeSeason) ??
    assigned.filter(s => s.enabled && !s.archived && s.startsAt && Date.parse(s.startsAt) > now)
      .sort((a,b) => Date.parse(a.startsAt!) - Date.parse(b.startsAt!))[0] ?? assigned[0]
  const startsAt = season?.startsAt && (!item.startsAt || Date.parse(season.startsAt) > Date.parse(item.startsAt)) ? season.startsAt : item.startsAt
  const endsAt = season?.endsAt && (!item.endsAt || Date.parse(season.endsAt) < Date.parse(item.endsAt)) ? season.endsAt : item.endsAt
  return { startsAt, endsAt, activeSeason, season }
}

export function status(item: Entry, doc: Document, now: number): keyof typeof statuses {
  if (item.archived) return "Archived"
  if (!item.enabled) return "Paused"
  const { startsAt, endsAt, season, activeSeason } = campaignWindow(item, doc, now)
  const seasonal = doc.seasonals.includes(item)
  if ((seasonal || season) && !doc.seasonalEnabled || season && (!season.enabled || season.archived)) return "Paused"
  if (endsAt && Date.parse(endsAt) <= now) return "Expired"
  if (startsAt && Date.parse(startsAt) > now) return "Scheduled"
  if (season && season !== activeSeason || seasonal && item !== activeSeason) return "Standby"
  if ("tokens" in item) {
    const themes = doc.themes.filter(t => available(t, now) && (!t.seasonalId || t.seasonalId === activeSeason?.id)
      && (t.id === activeSeason?.themeId || !doc.seasonals.some(s => s.themeId === t.id))).sort(byPriority)
    const active = themes.find(t => t.id === activeSeason?.themeId) || themes[0]
    if (item.id !== active?.id) return "Standby"
  }
  return "Published"
}

export const hex = /^#[0-9a-f]{6}$/i
export function contrast(a: string, b: string) {
  const luminance = (color: string) => {
    const [r, g, blue] = [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16) / 255)
      .map(v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4)
    return r * .2126 + g * .7152 + blue * .0722
  }
  const x = luminance(a), y = luminance(b)
  return (Math.max(x, y) + .05) / (Math.min(x, y) + .05)
}
export const tokenNames: Record<Token, string> = {
  primary: "Primary", secondary: "Secondary", accent: "Accent", background: "Background", surface: "Surface",
  text: "Body text", muted: "Muted text", border: "Border", link: "Link", hover: "Link hover",
  header: "Header", nav: "Navigation text", footer: "Footer", footerText: "Footer text",
  button: "Button", buttonText: "Button text", buttonHover: "Button hover", card: "Product card",
  price: "Price", salePrice: "Sale price", badge: "Badge", badgeText: "Badge text", cart: "Add to cart",
  checkout: "Checkout", announcement: "Announcement bar", announcementText: "Announcement text",
  flash: "Flash sale", flashText: "Flash sale text", category: "Category section", mist: "Mist",
}
const pairs: [Token, Token][] = [
  ["text","background"], ["muted","background"], ["text","surface"], ["link","background"], ["hover","background"],
  ["nav","header"], ["footerText","footer"], ["buttonText","button"], ["buttonText","buttonHover"],
  ["buttonText","cart"], ["buttonText","checkout"], ["price","card"], ["salePrice","card"],
  ["badgeText","badge"], ["announcementText","announcement"], ["flashText","flash"], ["text","category"],
]
export function paletteErrors(theme: Theme) {
  const tokens = { ...originalTokens }
  for (const key of Object.keys(tokens) as Token[]) tokens[key] = theme.tokens[key] ?? originalTokens[key]
  const errors = (Object.keys(tokens) as Token[]).filter(k => !hex.test(tokens[k])).map(k => tokenNames[k] + " needs a six-digit HEX value.")
  for (const [a, b] of pairs) {
    const ratio = contrast(tokens[a], tokens[b])
    if (ratio < 4.5) errors.push(`${tokenNames[a]} on ${tokenNames[b].toLowerCase()} has ${ratio.toFixed(2)}:1 contrast. Increase it to 4.5:1.`)
  }
  return errors
}

function localDestination(value: string) {
  if (!/^\/lk(?:\/|[?#]|$)/.test(value) || /[\s<>]/.test(value)) return false
  try {
    const decoded = decodeURIComponent(value)
    return !/\\|\/\/|[\x00-\x1f]|(?:^|\/)\.\.?(?:\/|[?#]|$)/.test(decoded)
      && /^\/lk(?:\/|$)/.test(new URL(value, "https://newsis.lk").pathname)
  } catch { return false }
}

export function validate(item: Entry, group: Group) {
  const errors: string[] = []
  if (!item.name.trim()) errors.push("Add an internal name.")
  if (item.startsAt && item.endsAt && Date.parse(item.endsAt) <= Date.parse(item.startsAt)) errors.push("Choose an end after the start.")
  if ("title" in item) {
    if (!item.title.trim()) errors.push("Add a title.")
    if (item.href && !localDestination(item.href)) errors.push("Use a local destination starting with /lk/.")
    if ([item.color, item.background, "overlay" in item && item.overlay].some(v => v && !hex.test(v))) errors.push("Use colours like #522044.")
    if (item.color && item.background && contrast(item.color, item.background) < 4.5) errors.push("Increase the text and background contrast to 4.5:1.")
    if ("style" in item && item.style === "countdown" && !item.endsAt) errors.push("Set the countdown end time.")
    if ("desktop" in item && item.desktop === false && item.mobile === false) errors.push("Enable at least one device.")
    if ("locations" in item && !item.locations?.length) errors.push("Select a display location.")
    if (group === "flash" && (!item.startsAt || !item.endsAt)) errors.push("Set both flash sale dates.")
    if ("popup" in item && item.popup && item.image && !item.alt?.trim()) errors.push("Add alternative text for the pop-up artwork.")
  }
  if ("tokens" in item) errors.push(...paletteErrors(item))
  return errors
}
