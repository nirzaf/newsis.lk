import { active, collections, enabled, end, priority, start } from "./schema"
import { defaultDocument, type Base, type Document, type Snapshot } from "./types"

export interface Version {
  revision: number
  draft: Document
  live: Document
  scheduled: Document | null
  scheduledAt?: string
}

export function initial(): Version {
  return { revision:0, draft:defaultDocument(), live:defaultDocument(), scheduled:null }
}

// No worker or timer is required for correctness. On the next write, the
// scheduled snapshot is folded into live even if an editor has a newer draft.
export function effective(version:Version, now:number):Version {
  if (version.scheduled && version.scheduledAt && Date.parse(version.scheduledAt) <= now) {
    return {...version,live:version.scheduled,scheduled:null,scheduledAt:undefined}
  }
  return version
}

export function published(version:Version, now:number):Snapshot {
  const state = effective(version, now)
  const doc = state.live
  let next = state.scheduledAt ? Date.parse(state.scheduledAt) : Infinity
  for (const group of collections) {
    for (const row of doc[group]) {
      if (!enabled(row)) continue
      for (const date of [start(row),end(row)]) if (date>now) next = Math.min(next,date)
    }
  }
  const seasonals = doc.seasonalEnabled ? doc.seasonals.filter(item=>active(item,now)).sort(priority) : []
  const season = seasonals[0]
  function visible<T extends Base>(items:T[]) {
    return items.filter(item => active(item,now) && (!item.seasonalId || item.seasonalId===season?.id)).sort(priority)
  }
  const themes = visible(doc.themes).filter(theme =>
    theme.id === season?.themeId || !doc.seasonals.some(s=>s.themeId===theme.id))
  const chosen = themes.find(t=>t.id===season?.themeId) || themes[0]
  const document:Document = {
    seasonalEnabled:doc.seasonalEnabled,
    seasonals:season ? [season] : [],
    themes:chosen ? [chosen] : [],
    heroes:visible(doc.heroes),
    announcements:visible(doc.announcements),
    offers:visible(doc.offers),
    sections:visible(doc.sections),
  }
  return {now,revision:state.revision,document,...(Number.isFinite(next) ? {next} : {})}
}
