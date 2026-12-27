import { useCentre } from "@/lib/centre/context"
import { mediaLink } from "@/lib/centre/snapshot"

export function Logo({ header = false }: { header?: boolean }) {
  const theme = useCentre().document.themes[0]
  const logo = mediaLink(theme?.logo)
  const mobile = mediaLink(theme?.mobileLogo)
  const image = <img className={header ? "wordmark" : undefined} width={header ? undefined : 140}
    src={logo || "/images/wordmark.png"} alt="Newsis" data-custom={logo ? "both" : mobile ? "mobile" : undefined} />
  return mobile ? <picture><source media="(max-width: 760px)" srcSet={mobile} />{image}</picture> : image
}
