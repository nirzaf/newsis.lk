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
  connection: {
    oauthReady: boolean; status: string; pageName?: string; igUsername?: string
    instagramLinked: boolean; tokenExpiresAt?: string
    pendingPages?: { id: string; name: string }[]
  }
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

  const connect = useMutation({
    mutationFn: () => sdk.client.fetch<{ url: string }>(endpoint + "/social/connect", { cache: "no-store" }),
    retry: false,
    onSuccess: result => { window.location.href = result.url },
    onError: error => toast.error(error.message || "Could not start Facebook connection."),
  })
  const pickPage = useMutation({
    mutationFn: (pageId: string) => sdk.client.fetch(endpoint + "/social/connect", { method: "POST", body: { pageId } }),
    retry: false,
    onSuccess: () => { void client.invalidateQueries({ queryKey }); toast.success("Facebook Page connected.") },
    onError: error => toast.error(error.message || "Could not connect that Page."),
  })
  const disconnect = useMutation({
    mutationFn: () => sdk.client.fetch(endpoint + "/social/connect", { method: "DELETE" }),
    retry: false,
    onSuccess: () => { void client.invalidateQueries({ queryKey }); toast.success("Facebook disconnected.") },
    onError: error => toast.error(error.message || "Could not disconnect."),
  })
  useEffect(() => {
    const result = new URLSearchParams(window.location.search).get("social")
    if (result === "connected") toast.success("Facebook connected. You can post promotions now.")
    else if (result === "pick-page") toast.success("Almost done — choose your Facebook Page below.")
    else if (result === "error") toast.error("Facebook connection did not finish. Click Connect Facebook and try again.")
    if (result) void client.invalidateQueries({ queryKey })
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  if (read.isPending) return <Hint>Loading social posting…</Hint>
  if (!read.data) return <div className="nc-stack">
    <Hint error>Could not load social posting. Check your session and Storefront access.</Hint>
    <div><Button size="small" onClick={() => read.refetch()}>Retry</Button></div>
  </div>

  const { config, connection, offers, posts } = read.data
  const channels: Channel[] = [...(facebook ? ["facebook" as const] : []), ...(instagram ? ["instagram" as const] : [])]
  const unconfigured = channels.filter(channel =>
    channel === "facebook" ? !config.facebookConfigured : !config.instagramConfigured)

  return <div className="nc-stack">
    <div className="nc-row">
      <StatusBadge color={connection.status === "connected" ? "green" : "orange"}>
        {connection.status === "connected"
          ? `Connected: ${connection.pageName ?? "Facebook Page"}`
          : "Facebook not connected"}
      </StatusBadge>
      <StatusBadge color={connection.instagramLinked ? "green" : "orange"}>
        {connection.instagramLinked
          ? `Instagram @${connection.igUsername ?? "linked"}`
          : "Instagram not linked"}
      </StatusBadge>
      <StatusBadge color={config.autoPost ? "green" : "grey"}>
        Auto-post on publish {config.autoPost ? "on" : "off"}
      </StatusBadge>
    </div>
    {connection.status !== "connected" && !connection.pendingPages?.length && <div className="nc-stack">
      <Hint>
        Connect once with the Facebook account that manages the Newsis Page.
        Your Instagram account is linked automatically if it is connected to the Page.
      </Hint>
      <div>
        <Button size="small" isLoading={connect.isPending}
          disabled={!canPublish || !connection.oauthReady || connect.isPending}
          onClick={() => connect.mutate()}>
          Connect Facebook
        </Button>
        {!connection.oauthReady && <Hint> A developer must finish the one-time Meta app setup on the server first.</Hint>}
        {!canPublish && <Hint> Marketing managers and administrators can connect.</Hint>}
      </div>
    </div>}
    {!!connection.pendingPages?.length && <div className="nc-stack">
      <Text weight="plus" size="small">Choose your Facebook Page</Text>
      {connection.pendingPages.map(page => <div key={page.id}>
        <Button size="small" variant="secondary" isLoading={pickPage.isPending}
          disabled={!canPublish || pickPage.isPending} onClick={() => pickPage.mutate(page.id)}>
          Connect {page.name}
        </Button>
      </div>)}
    </div>}
    {connection.status === "connected" && <div className="nc-row">
      {!connection.instagramLinked && <Hint>
        No Instagram professional account is linked to this Page yet. Link it in
        Facebook Page settings, then reconnect.
      </Hint>}
      <Button size="small" variant="secondary" isLoading={disconnect.isPending}
        disabled={!canPublish || disconnect.isPending} onClick={() => disconnect.mutate()}>
        Disconnect
      </Button>
    </div>}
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
        {unconfigured.join(" and ")} is not connected yet. Use Connect Facebook above.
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
