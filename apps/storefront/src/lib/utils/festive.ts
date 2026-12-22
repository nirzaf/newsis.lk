export type Festive = "christmas" | "newyear"

// Sri Lanka time. The theme is shown through 5 January 2027 and is gone from 6 January.
const NEW_YEAR_FROM = Date.parse("2026-12-27T00:00:00+05:30")
const ENDS = Date.parse("2027-01-06T00:00:00+05:30")

export function festiveTheme(now = Date.now()): Festive | null {
  if (now >= ENDS) return null
  return now >= NEW_YEAR_FROM ? "newyear" : "christmas"
}

/**
 * Early off switch: set the region metadata `festive_theme` to `off` in Medusa Admin.
 * In development only, `?festive=christmas|newyear|off` previews a theme.
 */
export function resolveFestive(
  regions: { metadata?: Record<string, unknown> | null }[],
  preview?: unknown
): Festive | null {
  if (import.meta.env?.DEV && typeof preview === "string") {
    return preview === "christmas" || preview === "newyear" ? preview : null
  }
  return regions.some(region => region.metadata?.festive_theme === "off") ? null : festiveTheme()
}
