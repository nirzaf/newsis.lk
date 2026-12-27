import { useState } from "react"
import { Button, Text, usePrompt } from "@medusajs/ui"
import { originalTokens, type Document, type Seasonal, type Theme, type Token } from "../../centre/types"
import { Block, Colour, Hint, Numeric, Pick, Toggle } from "./fields"
import { Catalogue } from "./Catalogue"
import { Media } from "./Media"
import { names, paletteErrors, seasons, seasonalTheme, tokenNames } from "./model"

const palettes: [string, Token[]][] = [
  ["Brand colours", ["primary", "secondary", "accent", "background", "surface", "mist", "text", "muted", "border", "link", "hover"]],
  ["Navigation & footer", ["header", "nav", "footer", "footerText"]],
  ["Buttons & checkout", ["button", "buttonText", "buttonHover", "cart", "checkout"]],
  ["Products & promotions", ["card", "price", "salePrice", "badge", "badgeText", "category", "announcement", "announcementText", "flash", "flashText"]],
]

export function Appearance({ theme, patch }: { theme: Theme; patch: (change: Partial<Theme>) => void }) {
  const prompt = usePrompt()
  const errors = paletteErrors(theme)
  return <>
    <div className="nc-between">
      <Text size="small" weight="plus">Colour contrast</Text>
      <Button variant="secondary" size="small" type="button" onClick={async () => {
        if (await prompt({ title: "Restore the Newsis design?", description: "Replace this design’s colours, logos, spacing and type settings. Keep its name and schedule.",
          confirmText: "Reset design", cancelText: "Cancel" })) {
          patch({ tokens: { ...originalTokens }, logo: undefined, mobileLogo: undefined, favicon: undefined,
            buttonRadius: undefined, cardRadius: undefined, sectionGap: undefined, bannerGap: undefined,
            font: undefined, motion: undefined })
        }
      }}>Reset design</Button>
    </div>
    {errors.length ? <div role="alert">{errors.map(error => <Hint error key={error}>{error}</Hint>)}</div>
      : <Hint>Checked text and background pairs meet 4.5:1 contrast.</Hint>}
    {palettes.map(([label, tokens], i) => <Block key={label} title={label} open={i === 0}>
      <div className="nc-pair">
        {tokens.map(key => <Colour key={key} label={tokenNames[key]} fallback={originalTokens[key]} value={theme.tokens[key]}
          change={v => patch({ tokens: { ...theme.tokens, [key]: v } })} />)}
      </div>
    </Block>)}
    <Block title="Brand images">
      <Media label="Desktop logo" value={theme.logo} change={logo => patch({ logo })} />
      <Media label="Mobile logo" value={theme.mobileLogo} change={mobileLogo => patch({ mobileLogo })} />
      <Media label="Favicon" value={theme.favicon} change={favicon => patch({ favicon })} />
    </Block>
    <Block title="Typography, shape & spacing" help="Leave measurements empty to inherit the original Newsis spacing.">
      <Pick label="Font" options={{ default: "Newsis", system: "System sans", serif: "Serif" }}
        value={theme.font ?? "default"} change={font => patch({ font })} />
      <div className="nc-pair">
        <Numeric label="Button radius (px)" max={200} value={theme.buttonRadius} change={buttonRadius => patch({ buttonRadius })} />
        <Numeric label="Card radius (px)" max={200} value={theme.cardRadius} change={cardRadius => patch({ cardRadius })} />
        <Numeric label="Section gap (px)" max={200} value={theme.sectionGap} change={sectionGap => patch({ sectionGap })} />
        <Numeric label="Banner gap (px)" max={200} value={theme.bannerGap} change={bannerGap => patch({ bannerGap })} />
      </div>
      <Toggle label="Allow animation" value={theme.motion !== false} change={motion => patch({ motion })} />
    </Block>
  </>
}

export function Season({ item, doc, change }: { item: Seasonal; doc: Document; change: (doc: Document, item: Seasonal) => void }) {
  const [paletteId] = useState(() => crypto.randomUUID())
  const patch = (part: Partial<Seasonal>) => change(doc, { ...item, ...part })
  const withPalette = (preset: string, part: Partial<Seasonal>) => {
    const other = doc.themes.filter(t => t.id !== paletteId)
    const themes = preset === "Custom" ? other : [...other, seasonalTheme(preset, item.id, paletteId)]
    change({ ...doc, themes }, { ...item, ...part, themeId: preset === "Custom" ? undefined : paletteId })
  }
  const selected = doc.themes.find(t => t.id === item.themeId)
  return <>
    <Block title="Seasonal design" open help="Choose a starting point, then set a theme and dates. Create custom colour palettes in Theme & Appearance.">
      <div className="nc-pair">
        <Pick label="Preset" value={item.preset || "Custom"} options={Object.fromEntries(seasons.map(s => [s, s]))}
          change={preset => {
            const update: Partial<Seasonal> = { preset, name: !item.name || item.name === item.preset ? preset : item.name,
              effect: preset === "Christmas" ? "christmas" : preset === "New Year" ? "newyear" : "none",
              animation: preset !== "Original Newsis" }
            if (!item.themeId || item.themeId === paletteId) withPalette(preset, update)
            else patch(update)
          }} />
        <Pick label="Theme" value={item.themeId || ""} options={{ "": "Keep active theme",
          ...Object.fromEntries(doc.themes.filter(t => !t.archived && (!t.seasonalId || t.seasonalId === item.id)).map(t => [t.id, t.name])) }}
          change={themeId => change({ ...doc, themes: doc.themes.filter(t => t.id !== paletteId || t.id === themeId) },
            { ...item, themeId: themeId || undefined })} />
      </div>
      {selected && <div className="nc-row">
        <div className="nc-thumb" aria-hidden>
          {(["primary","secondary","surface"] as const).map(k => <span key={k} style={{ backgroundColor: selected.tokens[k] ?? originalTokens[k] }} />)}
        </div>
        <Hint>{!selected.enabled || selected.archived ? "This theme is paused or archived." :
          selected.id === paletteId ? "This creates an editable theme for this campaign." : "This theme will be reserved for seasonal use."}</Hint>
      </div>}
      {item.preset && item.preset !== "Custom" && item.themeId !== paletteId && <div>
        <Button size="small" variant="secondary" type="button" onClick={() => withPalette(item.preset!, {})}>Use preset colours</Button>
      </div>}
      <Pick label="Decorative effect" options={{ none: "None", christmas: "Christmas lights", newyear: "New Year" }}
        value={item.effect ?? "none"} change={effect => patch({ effect })} />
      <Toggle label="Animate decorations" value={item.animation !== false} change={animation => patch({ animation })} />
    </Block>
    <Block title="Featured products" open>
      <Catalogue kind="products" ids={item.productIds ?? []} change={productIds => patch({ productIds })} />
    </Block>
    <Block title="Campaign content" open help="Linked content appears only while this campaign and the content are both active. Unlinking removes the seasonal restriction.">
      {(["heroes", "offers", "announcements", "sections"] as const).map(group => <div key={group}>
        <Text size="small" weight="plus">{names[group]}</Text>
        {doc[group].filter(entry => !entry.archived).map(entry => {
          const owner = doc.seasonals.find(s => s.id === entry.seasonalId && s.id !== item.id)
          return <Toggle key={entry.id} label={owner ? entry.name + " · " + owner.name : entry.name}
            value={entry.seasonalId === item.id} disabled={!!owner}
            change={include => change({ ...doc, [group]: doc[group].map(row => row.id !== entry.id ? row :
              { ...row, seasonalId: include ? item.id : undefined }) }, item)} />
        })}
        {!doc[group].some(row => !row.archived) && <Hint>No available content.</Hint>}
      </div>)}
    </Block>
  </>
}
