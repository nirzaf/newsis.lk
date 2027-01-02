# Facebook and Instagram promotion posting

Storefront Centre → **Social Posting** posts a published promotional offer to
the Newsis Facebook Page and Instagram professional account through Meta's
Graph API. Posting the same offer, channel and content twice returns the
existing post instead of duplicating it; every attempt is recorded in
`storefront_social_post` with its status, external link and error.

## Modes

- **Manual (default):** a marketing manager or administrator picks a published
  offer, reviews the caption, optionally pastes a public https image or
  MP4/MOV video URL, and clicks **Post now**. Without a media URL the offer
  image is used. Instagram requires media and posts video as a Reel.
- **Automatic:** set `NEWSIS_SOCIAL_AUTO_POST=1`. When a storefront revision
  is published, offers that are newly live or changed are posted to both
  channels. A social failure never blocks storefront publication; check the
  recent-posts list in admin and retry from there.

## Server configuration

Set these on the backend server only. Tokens are never stored in the
storefront document and never shown in admin.

| Variable | Purpose |
| --- | --- |
| `NEWSIS_META_PAGE_ID` | Facebook Page id |
| `NEWSIS_META_PAGE_TOKEN` | Page access token with `pages_manage_posts`, `pages_read_engagement`, `pages_show_list` (and `publish_video` for video) |
| `NEWSIS_META_IG_USER_ID` | Instagram professional (Business/Creator) account id linked to the Page |
| `NEWSIS_META_IG_TOKEN` | Token with `instagram_basic` and `instagram_content_publish`; defaults to the Page token |
| `NEWSIS_META_GRAPH_VERSION` | Optional Graph API version, defaults to `v25.0` |
| `NEWSIS_SOCIAL_AUTO_POST` | `1` enables automatic posting on publish |
| `NEWSIS_SITE_URL` | Optional public site origin, defaults to `https://newsis.lk` |

## Meta setup checklist

1. Create a Meta app for the Newsis business and add the Facebook Login /
   Pages and Instagram use cases.
2. Request `pages_manage_posts`, `pages_read_engagement`, `pages_show_list`,
   `publish_video`, `instagram_basic` and `instagram_content_publish`.
   Advanced Access needs App Review and Business Verification.
3. Grant the app to the Newsis Page and the linked Instagram professional
   account, then mint a long-lived Page token (or a system-user token) and
   store it in the server environment.
4. Confirm the Instagram account is Business or Creator; personal accounts
   cannot publish through the API.
5. Media must be reachable by Meta at a public https URL when posting.
   Instagram images should be JPEG; Reels should be vertical MP4/MOV
   (H.264/HEVC with AAC audio).

Instagram captions cannot contain clickable links, so generated Instagram
captions say "link in bio" while Facebook captions include the shop link.
