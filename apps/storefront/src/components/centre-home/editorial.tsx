import { useState } from "react"
import { colour, mediaLink } from "@/lib/centre/snapshot"
import type { Section } from "@/lib/centre/types"

function Promotion({ section }: { section: Section }) {
  const [failed, setFailed] = useState(false)
  const poster = mediaLink(section.poster) || mediaLink(section.image)
  if (failed) return <div>
    {poster && <img src={poster} alt={section.alt || ""} loading="lazy"/>}
    <p role="status">This video is unavailable.</p>
  </div>
  return <video controls playsInline preload="none" src={mediaLink(section.video)} poster={poster}
    aria-label={section.alt || section.title} onError={() => setFailed(true)}/>
}

export default function Editorial({ section, href, root }: { section: Section; href?: string; root: string }) {
  const { kind, subtitle, title, description, cta, badge } = section
  const image = mediaLink(section.image)
  const video = kind === "video" && mediaLink(section.video)
  const style = { backgroundColor: colour(section.background), color: colour(section.color) }
  const heading = <h2 style={{ color: style.color }}>{title}</h2>
  const photo = image && <img src={image} alt={section.alt || ""} loading="lazy"/>
  const link = href && cta && <a className="shop-link" href={href}>{cta}</a>

  if (kind === "testimonials") {
    if (!description) return null
    return <section className="centre-quote" data-mobile={section.mobile} style={style}>
      {heading}
      <figure>
        <blockquote>{description}</blockquote>
        {subtitle && <figcaption>{photo}{subtitle}</figcaption>}
      </figure>
      {link}
    </section>
  }

  if (kind === "newsletter") {
    // The storefront has no subscriptions API. Only a mail client or a configured
    // destination can complete this request. Never show a simulated confirmation.
    return <section className="centre-newsletter" data-mobile={section.mobile} style={style}>
      {heading}
      {subtitle && <p>{subtitle}</p>}
      {description && <p>{description}</p>}
      <a className="shop-link" href={href || "mailto:info@newsis.lk?subject=Newsis%20newsletter%20subscription&body=Please%20subscribe%20me%20to%20the%20Newsis%20newsletter."}>
        {cta || (href ? "Subscribe" : "Request updates by email")}
      </a>
    </section>
  }

  return <section className="editorial" style={style} data-mobile={section.mobile} data-kind={kind}
    data-text-only={!video && !image || undefined}>
    {video ? <Promotion section={section} key={video}/> : photo}
    <div>
      {(badge || subtitle) && <em>{badge || subtitle}</em>}
      {heading}
      {badge && subtitle && <p>{subtitle}</p>}
      {description && <p>{description}</p>}
      {kind === "tips" ? <a className="shop-link" href={href || root + "/blog"}>{cta || "Read the guides"}</a> : link}
    </div>
  </section>
}
