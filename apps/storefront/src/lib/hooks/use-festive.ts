import { useLoaderData } from "@tanstack/react-router"
import { useCentre } from "@/lib/centre/context"
import { festiveTheme } from "@/lib/utils/festive"

/** A region-level off switch overrides managed effects as well as legacy decorations. */
export function useFestive() {
  const settings = useLoaderData({ from: "__root__" })
  const { document, now } = useCentre()
  if (!document.seasonalEnabled || settings?.festiveDisabled) return null
  if (settings?.festivePreview !== undefined) return settings.festivePreview
  const seasonal = document.seasonals[0]
  if (seasonal) return seasonal.effect === "christmas" || seasonal.effect === "newyear" ? seasonal.effect : null
  return now ? festiveTheme(now) : settings?.festive ?? null
}
