import { Checkbox, Label } from "@medusajs/ui"
import type { Announcement, Content, Hero, Location, Offer, Section } from "../../centre/types"
import DealPicker from "../deals/DealPicker"
import { Block, Colour, Field, Hint, Numeric, Pick, Toggle } from "./fields"
import { Catalogue } from "./Catalogue"
import { Media } from "./Media"
import { paths, placements, type Group } from "./model"

type Props<T> = { item: T; patch: (values: Partial<T>) => void }

function Locations({ values, change, bar }: { values: Location[]; change: (v: Location[]) => void; bar?: boolean }) {
  return <Block title="Display locations" open>
    <div className="nc-pair">
      {(Object.keys(placements) as Location[]).map(place => <Label key={place} className="nc-row">
        <Checkbox checked={values.includes(place)} onCheckedChange={checked => {
          if (!checked) change(values.filter(p => p !== place))
          else if (bar && place === "header") change(["header"])
          else change([...values.filter(p => !bar || p !== "header"), place])
        }} />
        {place === "header" && bar ? "All pages" : placements[place]}
      </Label>)}
    </div>
    {!values.length && <Hint error>Select a display location.</Hint>}
  </Block>
}

function HeroSettings({ item, patch }: Props<Hero>) {
  return <>
    <Block title="Banner media" open help="Video takes precedence. Remove the video to show a still image. Use the fallback for reduced motion and playback errors.">
      <Media label="Desktop image" value={item.image} change={(image, asset) => patch({
        image, alt: asset?.alt || item.alt, focalX: asset?.focalX ?? item.focalX, focalY: asset?.focalY ?? item.focalY,
        mobileImage: item.mobileImage || asset?.mobile,
      })} />
      <Media label="Mobile image" value={item.mobileImage} change={mobileImage => patch({ mobileImage })} />
      <Media label="Desktop video" value={item.video} video change={(video, asset) => patch({
        video, poster: asset?.poster || item.poster, mobileVideo: item.mobileVideo || asset?.mobile,
      })} />
      <Media label="Mobile video" value={item.mobileVideo} video change={mobileVideo => patch({ mobileVideo })} />
      <Media label="Video poster" value={item.poster} change={poster => patch({ poster })} />
      <Media label="Fallback image" value={item.fallback} change={fallback => patch({ fallback })} />
      <Field label="Alternative text" value={item.alt} change={alt => patch({ alt })} maxLength={220} />
    </Block>
    <Block title="Layout & transitions">
      <div className="nc-pair">
        <Pick label="Text alignment" options={{ left: "Left", center: "Centre", right: "Right" }}
          value={item.align ?? "left"} change={align => patch({ align })} />
        <Pick label="Vertical position" options={{ top: "Top", center: "Middle", bottom: "Bottom" }}
          value={item.position ?? "center"} change={position => patch({ position })} />
        <Colour label="Overlay" value={item.overlay} change={overlay => patch({ overlay })} />
        <Numeric label="Overlay opacity (%)" value={item.opacity} change={opacity => patch({ opacity })} max={100} />
        <Numeric label="Focal point X (%)" value={item.focalX} change={focalX => patch({ focalX })} fallback={50} max={100} />
        <Numeric label="Focal point Y (%)" value={item.focalY} change={focalY => patch({ focalY })} fallback={50} max={100} />
        <Numeric label="Duration (seconds)" value={item.duration} change={duration => patch({ duration })} max={120} />
        <Pick label="Transition" options={{ none: "None", fade: "Fade", slide: "Slide" }}
          value={item.transition ?? "none"} change={transition => patch({ transition })} />
      </div>
    </Block>
    <Block title="Video playback" help="Autoplay requires muted sound. The storefront respects reduced-motion preferences.">
      <div className="nc-pair">
        <Toggle label="Autoplay" value={item.autoPlay} change={autoPlay => patch({ autoPlay, muted: autoPlay || item.muted })} />
        <Toggle label="Muted" value={item.muted !== false} change={muted => patch({ muted, autoPlay: muted && item.autoPlay })} />
        <Toggle label="Loop" value={item.loop} change={loop => patch({ loop })} />
        <Toggle label="Player controls" value={item.controls} change={controls => patch({ controls })} />
        <Toggle label="Play on mobile" value={item.mobilePlayback} change={mobilePlayback => patch({ mobilePlayback })} />
      </div>
    </Block>
  </>
}

function AnnouncementSettings({ item, patch }: Props<Announcement>) {
  return <>
    <Block title="Style & behaviour" open>
      <div className="nc-pair">
        <Pick label="Type" value={item.kind ?? "info"} change={kind => patch({ kind })}
          options={{ info: "Information", promotion: "Promotion", success: "Success", warning: "Warning", important: "Important", urgent: "Urgent" }} />
        <Pick label="Style" value={item.style ?? "static"} change={style => patch({ style })}
          options={{ static: "Static", rotate: "Rotating", ticker: "Scrolling ticker", slide: "Slide", fade: "Fade", countdown: "Countdown", alert: "Alert" }} />
        <Field label="Icon text" value={item.icon} change={icon => patch({ icon })} maxLength={48} />
        <Field label="Coupon code" value={item.coupon} change={coupon => patch({ coupon })} maxLength={80} tip="Shown for copying. Configure the discount in Medusa Promotions." />
        <Numeric label="Rotation (seconds)" value={item.interval} min={2} max={300} change={interval => patch({ interval })} />
        <Numeric label="Dismiss for (hours)" value={item.dismissHours} fallback={0} max={8760}
          tip="Use 0 to keep this announcement visible." change={dismissHours => patch({ dismissHours })} />
        <Toggle label="Sticky bar" value={item.sticky} change={sticky => patch({ sticky })} />
        <Toggle label="Show on desktop" value={item.desktop !== false} change={desktop => patch({ desktop })} />
      </div>
      <Pick label="Audience" value={item.audience ?? "all"} change={audience => patch({ audience })}
        options={{ all: "Everyone", guest: "Guests", customer: "Signed-in customers" }} />
    </Block>
    <Locations bar values={item.locations ?? ["header"]} change={locations => patch({ locations })} />
  </>
}

function SectionSettings({ item, patch }: Props<Section>) {
  return <Block title="Section layout" open>
    <Pick label="Section type" value={item.kind} options={paths} change={kind => patch({ kind })} />
    <div className="nc-pair">
      <Pick label="Layout" value={item.layout ?? "grid"} change={layout => patch({ layout })} options={{ grid: "Grid", carousel: "Carousel" }} />
      <Numeric label="Product limit" min={1} max={100} value={item.limit} change={limit => patch({ limit })} />
    </div>
    {item.kind === "video" && <>
      <Media video label="Section video" value={item.video} change={(video, asset) => patch({ video, poster: asset?.poster || item.poster })} />
      <Media label="Video poster" value={item.poster} change={poster => patch({ poster })} />
    </>}
    {item.kind === "gallery" && <>
      {item.images?.map((image, i) => <Media key={i} label={"Image " + (i + 1)} value={image}
        change={url => patch({ images: item.images?.flatMap((img, n) => n !== i ? [img] : url ? [url] : []) })} />)}
      {(item.images?.length ?? 0) < 32 && <Media label="Add gallery image"
        change={image => { if (image) patch({ images: [...(item.images ?? []), image] }) }} />}
    </>}
  </Block>
}

function OfferSettings({ item, patch, canPublish }: Props<Offer> & { canPublish: boolean }) {
  return <>
    <Block title="Promotion & eligibility" open>
      <DealPicker offer={item} onChange={patch} canPublish={canPublish} />
      <Field label="Terms and conditions" value={item.terms} change={terms => patch({ terms })} maxLength={3000} long />
      <Toggle label="Featured offer" value={item.featured} change={featured => patch({ featured })} />
    </Block>
    <Locations values={item.locations ?? ["offers"]} change={locations => patch({ locations })} />
    <Block title="Homepage pop-up" open help="Show this published offer when the homepage opens, independently of inline display locations. Only one offer per visitor per Colombo day; higher priority wins. Never shown in cart or checkout.">
      <Toggle label="Show as pop-up" value={item.popup} change={popup => patch({ popup: popup || undefined })} />
    </Block>
  </>
}

export function ContentFields({ item, group, patch, canPublish }: {
  item: Content; group: Group; patch: (updates: Partial<Hero | Offer | Section | Announcement>) => void; canPublish: boolean
}) {
  const bar = group === "announcements"
  return <>
    {group === "sections" && <SectionSettings item={item as Section} patch={patch} />}
    <Block title="Storefront copy" open>
      <Field label="Title" maxLength={180} value={item.title} change={title => patch({ title })} />
      <Field label="Subtitle" maxLength={240} value={item.subtitle} change={subtitle => patch({ subtitle })} />
      <Field label={bar ? "Message" : "Description"} long maxLength={1800} value={item.description} change={description => patch({ description })} />
      <div className="nc-pair">
        <Field label="Badge" value={item.badge} maxLength={80} change={badge => patch({ badge })} />
        <Field label="Button text" value={item.cta} maxLength={72} change={cta => patch({ cta })} />
      </div>
      <Field label="Destination" maxLength={500} value={item.href} placeholder="/lk/store" change={href => patch({ href })}
        tip="Use the local path to a Newsis page, product or category." />
    </Block>
    {group === "heroes" ? <HeroSettings item={item} patch={patch} /> : <Block title="Artwork" open={!bar}>
      <Media label="Artwork" value={item.image} change={(image, asset) => patch({ image, alt: asset?.alt || item.alt })} />
      <Field label="Alternative text" maxLength={220} value={item.alt} change={alt => patch({ alt })} />
    </Block>}
    {bar && <AnnouncementSettings item={item as Announcement} patch={patch} />}
    <Block title="Products & categories" open={group === "flash" || group === "offers"}>
      <Catalogue kind="products" ids={item.productIds ?? []} change={productIds => patch({ productIds })} />
      <Catalogue kind="categories" ids={item.categoryIds ?? []} change={categoryIds => patch({ categoryIds })} />
    </Block>
    {(group === "flash" || group === "offers") && <OfferSettings item={item as Offer} patch={patch} canPublish={canPublish} />}
    <Block title="Colours & mobile visibility">
      <div className="nc-pair">
        <Colour label="Background" value={item.background} change={background => patch({ background })} />
        <Colour label="Text colour" value={item.color} change={color => patch({ color })} />
      </div>
      <Toggle label="Show on mobile" value={item.mobile !== false} change={mobile => patch({ mobile })} />
    </Block>
  </>
}
