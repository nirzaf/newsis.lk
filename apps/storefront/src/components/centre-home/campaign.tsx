import { ChevronLeft, ChevronRight, ArrowRight } from "@medusajs/icons"
import { useEffect, useRef, useState, type CSSProperties } from "react"
import { defaultDocument, type Hero, type Section } from "@/lib/centre/types"
import { useCentre } from "@/lib/centre/context"
import { useFestive } from "@/lib/hooks/use-festive"
import { colour, mediaLink } from "@/lib/centre/snapshot"
import { mobileQuery, swipe, useMedia, videoSource } from "@/components/centre-home/model"

const originals = defaultDocument().heroes
const reducedQuery = "(prefers-reduced-motion: reduce)"

function MotionIcon({ paused }: { paused: boolean }) {
  return <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d={paused ? "M7 4v16l13-8z" : "M6 4h4v16H6zm8 0h4v16h-4z"}/>
  </svg>
}

function Artwork({ hero, useFallback, priority }: { hero: Hero; useFallback: boolean; priority: boolean }) {
  const [error, setError] = useState(false)
  const fallback = mediaLink(hero.fallback)
  const mobileImage = mediaLink(hero.mobileImage)
  const desktop = mediaLink(hero.image) || mediaLink(hero.poster)
  const src = error || useFallback ? fallback || desktop : desktop || fallback || mobileImage
  if (!src) return null
  const image = <img src={src} alt={hero.alt || ""} fetchPriority={priority ? "high" : "auto"}
    loading={priority ? "eager" : "lazy"} onError={() => setError(true)}/>
  if (error || useFallback || (!mobileImage && !fallback)) return image
  return <picture>
    {fallback && (hero.video || hero.mobileVideo) && <source media={reducedQuery} srcSet={fallback}/>}
    {mobileImage && <source media={mobileQuery} srcSet={mobileImage}/>}
    {image}
  </picture>
}

type CampaignProps = {
  mobile: boolean | null
  slides: Hero[]
  section: Section
  link: (hero: Hero) => string | undefined
  motion: boolean
  priority: boolean
  primary: boolean
}

export default function Campaign({ mobile, slides, section, link, motion, priority, primary }: CampaignProps) {
  const festive = useFestive()
  const reduced = useMedia(reducedQuery)
  const { now } = useCentre()
  const [current, setCurrent] = useState<string>()
  const [stopped, setStopped] = useState(false)
  const [hovered, setHovered] = useState(false)
  const [focused, setFocused] = useState(false)
  const [paused, setPaused] = useState(true)
  const [failedSource, setFailedSource] = useState<string>()
  const player = useRef<HTMLVideoElement>(null)
  const manualPause = useRef(false)
  const start = useRef<{ x: number; y: number } | null>(null)
  const index = Math.max(0, slides.findIndex(item => item.id === current))
  const hero = slides[index]
  const multiple = slides.length > 1
  const next = slides[(index + 1) % slides.length]
  const animated = motion && reduced === false
  const duration = animated && multiple ? hero.duration : 0
  const source = mobile === null ? undefined : videoSource(hero, mobile)
  const failed = !!source && failedSource === source
  const video = mobile === null ? !!(hero.video || hero.mobileVideo) : !!source
  const muted = hero.muted !== false
  const useFallback = !!hero.fallback && (failed || (video && !motion) ||
    (mobile === true && !!hero.video && !source && !hero.mobileImage))
  const poster = (reduced || !motion) && hero.fallback ? hero.fallback : hero.poster
  const href = link(hero)
  const Wrapper = href ? "a" : "div"
  const Heading = primary ? "h1" : "h2"
  const date = new Date(now)
  const newYear = now ? " " + (date.getUTCFullYear() + Number(date.getUTCMonth() === 11)) : ""
  const greeting = festive === "christmas" ? "Merry Christmas" : festive === "newyear" ? "Happy New Year" + newYear : null
  const original = originals.find(item => item.original === hero.original)
  const badge = original && greeting && original.badge === hero.badge ? greeting : hero.badge
  const flexible = !hero.original || !!hero.align || !!hero.position || hero.title.length + (hero.subtitle?.length ?? 0) > 20 ||
    (hero.description?.length ?? 0) > 90 || (hero.cta?.length ?? 0) > 14 || (badge?.length ?? 0) > 30
  const focal = hero.focalX != null || hero.focalY != null
  const style = {
    color: colour(hero.color) || colour(section.color),
    backgroundColor: colour(hero.background) || colour(section.background),
    ...(focal
      ? { "--hero-focus": (hero.focalX ?? 50) + "% " + (hero.focalY ?? 50) + "%" } : {}),
  } as CSSProperties

  useEffect(() => {
    if (!duration || stopped || hovered || focused) return
    const timer = setTimeout(() => setCurrent(next.id), duration * 1000)
    return () => clearTimeout(timer)
  }, [duration, hero.id, next.id, stopped, hovered, focused])

  useEffect(() => {
    const element = player.current
    if (!element || !source || failed) return
    setPaused(element.paused)
    element.muted = muted
    let observer: IntersectionObserver | undefined
    if (animated && hero.autoPlay && muted && !manualPause.current) {
      const play = () => {
        if (!manualPause.current) void element.play().catch(() => setPaused(element.paused))
      }
      if (priority || !window.IntersectionObserver) play()
      else {
        observer = new IntersectionObserver(([entry]) => {
          if (!entry.isIntersecting) return
          observer?.disconnect()
          play()
        })
        observer.observe(element)
      }
    }
    return () => {
      observer?.disconnect()
      element.pause()
    }
  }, [animated, source, failed, hero.id, hero.autoPlay, muted, priority])

  function choose(id: string) {
    setStopped(true)
    setCurrent(id)
  }

  function move(direction: number) {
    choose(slides[(index + direction + slides.length) % slides.length].id)
  }

  function togglePlayback() {
    const element = player.current
    if (!element) return
    manualPause.current = !element.paused
    if (element.paused) void element.play().catch(() => setPaused(true))
    else element.pause()
  }

  return <section aria-label={section.title || "Featured products"} aria-description={section.subtitle || undefined}
    className="campaign" style={style} data-slide={hero.original || "custom"}
    data-colour={style.color ? true : undefined} data-focal={focal || undefined}
    data-mobile={section.mobile === false ? false : hero.mobile}
    data-align={hero.align ?? (hero.original ? undefined : "left")} data-position={hero.position} data-transition={motion ? hero.transition : "none"}
    data-many={slides.length > 4 || undefined} data-flexible={flexible || undefined}
    aria-roledescription={multiple ? "carousel" : undefined}
    onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}
    onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
    onKeyDown={event => {
      if (!multiple || event.altKey || event.metaKey || event.ctrlKey) return
      switch (event.key) {
        case "ArrowRight":
          move(1)
          break
        case "ArrowLeft":
          move(-1)
          break
        case "Home":
          choose(slides[0].id)
          break
        case "End":
          choose(slides[slides.length - 1].id)
          break
        default: return
      }
      event.preventDefault()
    }}
    onTouchStart={event => {
      const touch = event.touches[0]
      start.current = event.touches.length === 1 ? { x: touch.clientX, y: touch.clientY } : null
    }}
    onTouchCancel={() => { start.current = null }}
    onTouchEnd={event => {
      const touch = event.changedTouches[0]
      if (!start.current || !touch) return
      const direction = swipe(start.current.x - touch.clientX, start.current.y - touch.clientY)
      start.current = null
      if (multiple && direction) move(direction)
    }}>
    <Wrapper href={href} className="centre-slide" tabIndex={multiple && !href ? 0 : undefined}
      aria-live={duration && !stopped ? "off" : "polite"} aria-atomic="true">
      <Artwork key={[hero.id, hero.image, hero.mobileImage, hero.fallback].join(":")} hero={hero}
        useFallback={useFallback} priority={priority}/>
      {video && !failed && <video key={hero.id} ref={player} src={source} poster={mediaLink(poster)}
        muted={muted} loop={hero.loop} playsInline preload="none" aria-hidden="true"
        onPlaying={() => setPaused(false)} onPause={() => setPaused(true)}
        onEnded={() => setPaused(true)} onError={() => setFailedSource(source)}/>}
      {(hero.overlay || (!hero.original && !style.color)) && <div className="centre-overlay" aria-hidden="true"
        style={{ backgroundColor: colour(hero.overlay), opacity: (hero.opacity ?? 55) / 100 }}/>}
      {festive && <div className="festive-sky" aria-hidden="true"/>}
      <div className="campaign-copy" key={hero.id + "-copy"}>
        {badge && <p>{badge}</p>}
        <Heading><em>{hero.title}</em>{hero.subtitle && " " + hero.subtitle}</Heading>
        {hero.description && <div>{hero.description}</div>}
        {href && hero.cta && <span>{hero.cta} <ArrowRight aria-hidden/></span>}
      </div>
    </Wrapper>
    {video && !failed && <button type="button" className="hero-motion" data-minimal={hero.controls === false && !paused}
      aria-label={paused ? "Play animation" : "Pause animation"} onClick={togglePlayback}>
      <MotionIcon paused={paused}/>
    </button>}
    {!!duration && <button type="button" className="hero-motion centre-rotation"
      aria-label={stopped ? "Start slideshow" : "Pause slideshow"} onClick={() => setStopped(value => !value)}>
      <MotionIcon paused={stopped}/>
    </button>}
    {multiple && <>
      <button type="button" className="prev" aria-label="Previous campaign" onClick={() => move(-1)}><ChevronLeft/></button>
      <button type="button" className="next" aria-label="Next campaign" onClick={() => move(1)}><ChevronRight/></button>
      {slides.length > 4
        ? <div className="dots centre-counter">{index + 1} / {slides.length}</div>
        : <div className="dots">{slides.map((item, i) =>
          <button type="button" key={item.id} aria-label={item.title} aria-pressed={i === index} onClick={() => choose(item.id)}/>
        )}</div>}
    </>}
  </section>
}
