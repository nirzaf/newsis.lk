# Facebook and Instagram promotion posting

Storefront Centre → **Social Posting** posts a published promotional offer to
the Newsis Facebook Page and Instagram professional account through Meta's
Graph API. Posting the same offer, channel and content twice returns the
existing post instead of duplicating it; every attempt is recorded in
`storefront_social_post` with its status, external link and error.

## Deployment boundary (disconnected by default)

The standard application release keeps social accounts disconnected and automatic
posting off. The production Compose configuration remains byte-identical to the
previous verified infrastructure baseline; it does not inject additional Meta
credentials or automatic-posting flags. Absent settings are fail-closed: the
application reports both channels unconfigured, OAuth connection unavailable,
manual publishing refuses before contacting Meta, and publishing a storefront
revision does not trigger external posting. The additive tables start empty.

Any future Meta app credentials, Page/Instagram connection, or automatic-posting
activation requires separately authorized operator configuration under the existing
protected infrastructure change process. Do not add credentials to the repository
or bypass the deployment controller's Compose gate.

## Connecting Facebook (one click, for managers)

1. Open Storefront Centre → **Social Posting**.
2. Click **Connect Facebook** and approve on Facebook with the account that
   manages the Newsis Page.
3. If the account manages several Pages, pick the Newsis Page. Done.

The linked Instagram professional account is detected automatically. The
tab then shows "Connected: <Page>" and "Instagram @<username>", with a
Disconnect button. Tokens are stored encrypted on the server and are never
shown in admin. Page tokens obtained this way do not expire unless the
manager's Facebook password changes or access is revoked — then just click
Connect Facebook again.

## Modes

- **Manual (default):** a marketing manager or administrator picks a published
  offer, reviews the caption, optionally pastes a public https image or
  MP4/MOV video URL, and clicks **Post now**. Without a media URL the offer
  image is used. Instagram requires media and posts video as a Reel.
- **Automatic:** set `NEWSIS_SOCIAL_AUTO_POST=1`. When a storefront revision
  is published, offers that are newly live or changed are posted to both
  channels. A social failure never blocks storefront publication; check the
  recent-posts list in admin and retry from there.

## One-time developer setup (cannot be eliminated)

Meta requires an app before any website can post to a Page. This is done
once by a developer; managers never see it.

1. At developers.facebook.com create a Meta app for the Newsis business.
   Add the Facebook Login use case.
2. In Facebook Login settings, whitelist this Valid OAuth Redirect URI:
   `https://admin.newsis.lk/admin/storefront/social/connect/callback`
   (or set `NEWSIS_META_REDIRECT_URI` to your backend's equivalent URL and
   whitelist that). Add the admin domain to App Domains.
3. Set on the backend server only:
   - `NEWSIS_META_APP_ID` — the Meta app id
   - `NEWSIS_META_APP_SECRET` — the Meta app secret
   - `NEWSIS_META_REDIRECT_URI` — optional, defaults to the URL above
   - `NEWSIS_SOCIAL_TOKEN_KEY` — optional; token encryption falls back to
     the existing `COOKIE_SECRET`, so normally nothing extra is needed.
4. Request Advanced Access for `pages_manage_posts`,
   `pages_read_engagement`, `pages_show_list`, `publish_video`,
   `instagram_basic`, `instagram_content_publish` and
   `business_management`. This needs Meta **App Review** and Business
   Verification, and is the slow part — start it early. Until approved,
   only people with a role on the Meta app can connect.
5. Confirm the Instagram account is Business or Creator and linked to the
   Facebook Page; personal accounts cannot publish through the API.
6. Apply the operator schema scope `centre-social-v1` (creates
   `storefront_social_post` and `storefront_social_connection`).

## Legacy server-token configuration (fallback)

If no DB connection exists, posting falls back to server environment
variables. Tokens are never stored in the storefront document and never
shown in admin.

| Variable | Purpose |
| --- | --- |
| `NEWSIS_META_PAGE_ID` | Facebook Page id |
| `NEWSIS_META_PAGE_TOKEN` | Page access token with `pages_manage_posts`, `pages_read_engagement`, `pages_show_list` (and `publish_video` for video) |
| `NEWSIS_META_IG_USER_ID` | Instagram professional (Business/Creator) account id linked to the Page |
| `NEWSIS_META_IG_TOKEN` | Token with `instagram_basic` and `instagram_content_publish`; defaults to the Page token |
| `NEWSIS_META_GRAPH_VERSION` | Optional Graph API version, defaults to `v25.0` |
| `NEWSIS_SOCIAL_AUTO_POST` | `1` enables automatic posting on publish |
| `NEWSIS_SITE_URL` | Optional public site origin, defaults to `https://newsis.lk` |

Media must be reachable by Meta at a public https URL when posting.
Instagram images should be JPEG; Reels should be vertical MP4/MOV
(H.264/HEVC with AAC audio).

Instagram captions cannot contain clickable links, so generated Instagram
captions say "link in bio" while Facebook captions include the shop link.
