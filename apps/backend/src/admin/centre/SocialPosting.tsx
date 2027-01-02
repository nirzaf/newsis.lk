import { useEffect, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Button, StatusBadge, Text, toast } from "@medusajs/ui"
import { endpoint, sdk } from "./client"
import { Field, Hint, Pick, Toggle } from "./fields"

type Channel = "facebook" | "instagram"
interface SocialOffer {
  id: string; name: string; title: string; image?: string; href?: string
  flash: boolean; caption: string
}
interface SocialPost {
  id: string; offerId: string; channel: Channel; status: string
  externalUrl?: string | null; error?: string | null; attempts: number; createdAt: string
}
interface SocialState {
  config: { facebookConfigured: boolean; instagramConfigured: boolean; autoPost: boolean; graphVersion: string }
  offers: SocialOffer[]
  posts: SocialPost[]
}

const queryKey = ["storefront-centre", "social"]

export function SocialPosting({ canPublish }: { canPublish: boolean }) {
  const client = useQueryClient()
  const read = useQuery({
    queryKey, retry: false, gcTime: 0,
    queryFn: ({ signal }) => sdk.client.fetch<SocialState>(endpoint + "/social", { signal, cache: "no-store" }),
  })
  const [offerId, setOfferId] = useState("")
  const [caption, setCaption] = useState("")
  const [mediaUrl, setMediaUrl] = useState("")
  const [facebook, setFacebook] = useState(true)
  const [instagram, setInstagram] = useState(true)
  const offer = read.data?.offers.find(item => item.id === offerId) ?? read.data?.offers[0]

  useEffect(() => {
    if (offer && offer.id !== offerId) setOfferId(offer.id)
  }, [offer, offerId])
  useEffect(() => { setCaption(offer?.caption ?? "") }, [offer?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const post = useMutation({
    mutationFn: () => sdk.client.fetch<{ posts: SocialPost[] }>(endpoint + "/social", {
      method: "POST",
      body: {
        offerId: offer!.id,
        channels: [...(facebook ? ["facebook"] : []), ...(instagram ? ["instagram"] : [])],
        caption: caption.trim() || undefined,
        mediaUrl: mediaUrl.trim() || undefined,
      },
    }),
    retry: false,
    onSuccess: result => {
      void client.invalidateQueries({ queryKey })
      const failed = result.posts.filter(item => item.status === "failed")
      if (failed.length) toast.error(failed.map(item => `${item.channel}: ${item.error}`).join(" "))
      else toast.success("Posted to " + result.posts.map(item => item.channel).join(" and ") + ".")
    },
    onError: error => toast.error(error.message || "Could not post to social media."),
  })

  if (read.isPending) return <Hint>Loading social posting…</Hint>
  if (!read.data) return <div className="nc-stack">
    <Hint error>Could not load social posting. Check your session and Storefront access.</Hint>
    <div><Button size="small" onClick={() => read.refetch()}>Retry</Button></div>
  </div>

  const { config, offers, posts } = read.data
  const channels: Channel[] = [...(facebook ? ["facebook" as const] : []), ...(instagram ? ["instagram" as const] : [])]
  const unconfigured = channels.filter(channel =>
    channel === "facebook" ? !config.facebookConfigured : !config.instagramConfigured)

  return <div className="nc-stack">
    <div className="nc-row">
      <StatusBadge color={config.facebookConfigured ? "green" : "orange"}>
        Facebook {config.facebookConfigured ? "configured" : "not configured"}
      </StatusBadge>
      <StatusBadge color={config.instagramConfigured ? "green" : "orange"}>
        Instagram {config.instagramConfigured ? "configured" : "not configured"}
      </StatusBadge>
      <StatusBadge color={config.autoPost ? "green" : "grey"}>
        Auto-post on publish {config.autoPost ? "on" : "off"}
      </StatusBadge>
    </div>
    {(!config.facebookConfigured || !config.instagramConfigured) && <Hint>
      Set NEWSIS_META_PAGE_ID, NEWSIS_META_PAGE_TOKEN and NEWSIS_META_IG_USER_ID on the backend
      server to enable posting. Tokens are never shown in admin. Set NEWSIS_SOCIAL_AUTO_POST=1
      to post newly published offers automatically.
    </Hint>}
    {!offers.length && <Hint>Publish a promotional offer first, then post it here.</Hint>}
    {!!offers.length && <>
      <Pick label="Published offer" value={offer?.id ?? ""} change={setOfferId}
        options={Object.fromEntries(offers.map(item => [item.id, item.name || item.title]))} />
      <Field label="Caption" long maxLength={2200} value={caption} change={setCaption}
        tip="Facebook gets the shop link appended in the generated caption. Instagram captions cannot contain clickable links." />
      <Field label="Media URL (optional)" value={mediaUrl} change={setMediaUrl}
        placeholder="https://newsis.lk/…/promotion-video.mp4"
        tip="Public https image or MP4/MOV video. Leave blank to use the offer image. Instagram requires media; video posts as a Reel." />
      <div className="nc-row">
        <Toggle label="Facebook Page" value={facebook} change={setFacebook} />
        <Toggle label="Instagram" value={instagram} change={setInstagram} />
      </div>
      {!!unconfigured.length && <Hint error>
        {unconfigured.join(" and ")} is not configured on the server yet.
      </Hint>}
      <div>
        <Button size="small" isLoading={post.isPending}
          disabled={!canPublish || !offer || !channels.length || !!unconfigured.length || post.isPending}
          onClick={() => post.mutate()}>
          Post now
        </Button>
        {!canPublish && <Hint> Marketing managers and administrators can post.</Hint>}
      </div>
    </>}
    {!!posts.length && <div className="nc-stack">
      <Text weight="plus" size="small">Recent posts</Text>
      {posts.map(item => <div key={item.id} className="nc-between">
        <span className="nc-row">
          <StatusBadge color={item.status === "published" ? "green" : item.status === "failed" ? "red" : "orange"}>
            {item.status}
          </StatusBadge>
          <Text size="small">{item.channel} · {new Date(item.createdAt).toLocaleString("en-LK", { timeZone: "Asia/Colombo" })}</Text>
        </span>
        {item.externalUrl
          ? <a href={item.externalUrl} target="_blank" rel="noreferrer">View post</a>
          : item.error && <Hint error>{item.error}</Hint>}
      </div>)}
    </div>}
  </div>
}
