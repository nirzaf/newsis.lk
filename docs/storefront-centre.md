# NEWSIS Storefront Centre

Open **Storefront** in QTS Commerce Admin. On a phone, use the **Storefront area** menu. For a short walkthrough of any task, open **Guides → Storefront guide**. The examples there are safe to explore. Each walkthrough links to the matching editor.

**Save draft** updates the shared draft for the whole team. **Publish now** makes the entire current draft public, including unsaved edits. Check **Unpublished changes** before publishing, even when you changed only one banner.

[Media and banners](#change-a-homepage-banner) · [Homepage order](#reorder-homepage-sections) · [Offers and flash sales](#create-a-promotional-offer) · [Announcements](#publish-an-announcement) · [Themes and seasons](#change-theme-colours) · [Preview and publish](#preview-and-publish) · [Undo changes](#undo-a-change)

## Start with Overview

[Open the mobile Admin view](storefront-centre/admin-phone.png)

![Storefront Overview with the current revision, draft summary and campaign calendar](storefront-centre/overview.png)

Check your role and revision under **Storefront**. In **Campaign calendar**, **Active** and **Scheduled** show items in published content. **Expiring offers** lists active offers ending within seven days. A separate **Publication due** notice means a copy of the whole draft is waiting to go live.

| Role | What you can do |
| --- | --- |
| Viewer | Review content, previews and activity. |
| Content editor | Also upload media, edit and save the shared draft, and restore an earlier draft. |
| Marketing manager | Also create promotions, remove unused media, publish now or later, cancel a publication and unpublish. |
| Administrator | Also manage other users’ roles in **Overview → Team access**. |

If someone saves a newer revision, note your unsaved edits first. Use **Discard changes** to load the latest version, check what changed and reapply only what is still needed.

## Change a homepage banner

1. In **Hero Banners**, select the banner name or **New hero banner**. Give it an **Internal name** for staff. Under **Storefront copy**, enter a short **Title**, **Button text** and a local **Destination** such as `/lk/store`.
2. Under **Banner media**, choose or replace the **Desktop image** and **Mobile image**. Write **Alternative text** that describes the image. To replace a video with a still, remove both **Desktop video** and **Mobile video**. Video takes precedence.
3. In **Layout & transitions**, position the text away from the product. Adjust the focal point to keep the subject in view and the overlay to keep text legible.
4. Turn on **Enabled**. Set **Start** and **End** under **Schedule in Colombo** if the banner is temporary. Choose **Apply & preview**, check the crop and button on each device, then **Save draft**. [Review and publish](#preview-and-publish) when ready.

![Hero banner editor with storefront copy and separate desktop and mobile media](storefront-centre/hero.png)

### Upload a video or prepare an image

[View the media library](storefront-centre/media.png)

In **Media Library**, use **All sources** to switch between **Website** (banners, videos and other site artwork), **Products** (published catalogue photos) and **Uploads**. Search by filename or product name. Website and product files are read-only. Open a banner or section and use **Choose** or **Replace** to select one without uploading a copy.

For a new file, use **Choose files** or drop files into the upload area. Open the uploaded item to edit it.

| File | How to prepare it |
| --- | --- |
| JPEG, PNG, WebP or AVIF up to 25 MB by default | Set **Alternative text** and select the subject. Under **Crop**, choose **Desktop hero**, **Tablet hero** or **Mobile hero**. Adjust **Zoom** and use **Save cropped copy** to keep the original. |
| MP4 or WebM up to 20 MiB and two minutes | Pause on a clear frame. Select **Use current frame as poster** and **Save changes**. In the banner, choose the video, check **Video poster** and add a **Fallback image** for playback errors or reduced motion. |

Every enabled banner needs **Alternative text** and at least one desktop image, poster or fallback. Under **Video playback**, **Autoplay** requires **Muted**. Check **Loop**, **Player controls** and **Play on mobile**. Preview both the moving image and the still. If you change a library item’s defaults, reselect it in the banner. Before removing a file, check **Used in** for draft, scheduled and live placements.

### Automatic image optimisation

Choose up to 20 files in the library or the media picker. Each upload shows progress, then a preview, saved size and dimensions. Use **Retry** on a failed file. Successful rows stay saved. The same request ID reuses the saved asset if its response was lost.

Storefront administrators can open **Media Library → Image settings**. The defaults are 25,000,000 input bytes, 1,000,000 saved bytes per image, WebP, quality 90 down to 65 and a longest side of 2400 pixels. Choose **Restore defaults** then **Save settings** to reset. Each save records the administrator and revision. Changes affect new uploads and generated copies only.

The server checks the file extension, type and content. Use a single still image up to 24 megapixels and 12,000 pixels per side. It corrects orientation, strips metadata and reduces quality before reducing dimensions. It preserves transparency and never enlarges the source. Clean single-chunk WebP files can pass through after decoding. The size cap applies separately to mobile images, thumbnails, crops and video posters. Posters remain WebP.

Medusa’s native picker accepts up to 25 MB per file. Send up to 10 files totalling 25 MB per native image request, including any accompanying files. Native controls use Medusa’s standard progress display. The server applies the saved policy there too. Keep product changes in ERPNext.

## Reorder homepage sections

1. In **Homepage Sections**, clear the search and set **Status** to **Current**.
2. Drag the grip, focus it and press the up or down arrow, or open the row menu and choose **Move up** or **Move down**. Higher **Priority** values appear first. List order settles ties.
3. To add a row, choose **New homepage section**, then **Section type**. For product sections, choose the products or categories and check **Layout** and **Product limit** where available.
4. Check **Enabled**, dates and **Show on mobile**. Save the draft and preview the order from top to bottom. For a missing hero, check both the **Hero carousel** section and the banner itself.

![Desktop homepage showing the hero and the order of shopping sections](storefront-centre/homepage.png)

The original homepage starts with **Hero carousel**, **Shop by category** (the **Featured categories** section), **Daily favourites**, **Featured collections** and **Grooming tips**. To display a deal on this page, enable the matching **Special offers** or **Flash sales** section and select **Homepage** on the deal.

## Create a promotional offer

1. Open **Promotional Offers → New promotional offer**. Add the title, artwork, button destination, **Terms and conditions** and **Display locations**. Leave an editorial feature unlinked if it gives no discount. The promotional card displays the full selected artwork inside a responsive frame, including portrait and square designs. Empty space follows the card background; artwork is not stretched or cropped. Keep essential promotion terms in the editable title/description as well, and check desktop and mobile preview before publishing.
2. For a discount, open **Promotion & eligibility**. Use **Find a promotion by code**, then **Link promotion and copy its targets and dates**. Check the copied products, categories and dates. **Restore targets and dates** copies them again from Medusa.
3. If you need a new discount and have publishing access, choose **Create promotion**. Enter the campaign name, code, dates and **Discount type**. Set eligible items, customers, minimum subtotal and limits. With **Apply automatically** off, customers must enter the coupon code in their cart.
4. Review the terms before **Create and link**. This creates the campaign and promotion in Medusa immediately. A promotion created here needs a published, active linked offer and an active campaign for redemption. An independently managed Medusa promotion can continue after you hide the offer.
5. Enable the offer, save and review the draft. Verify the discount in a test store with qualifying and non-qualifying carts before publishing publicly. Preview alone cannot verify cart totals.

![Promotional offer editor with promotion selection, eligibility and display locations](storefront-centre/offers.png)

**Check the limits.** If you select both products and categories, selected products must belong to a selected category. **Maximum discounted units** caps the units receiving a discount. Exceeding **Purchase limit per order** removes the discount. For **Buy X Get Y**, customers add both the qualifying and reward items. Only one Centre discount applies, and other Medusa discounts take priority.

For a fixed discount, turn on **Cap the discount per order** to split the maximum amount across eligible units. Otherwise the amount applies to each eligible unit. A campaign budget covers all redemptions. It does not set a per-order ceiling on a percentage discount.

### Show a promotional offer as a homepage pop-up

1. Open **Storefront → Promotional Offers**, then open an existing offer or create a new one. Set its title, description, artwork, alternative text, Shop now destination and the existing start/end dates in Colombo. Link a promotion only if a real discount is intended.
2. In **Homepage pop-up**, turn on **Show as pop-up**. This setting defaults off; the existing inline **Display locations** remain independent (keep **Offers page** selected so shoppers can find the offer again). **Priority** determines which of several eligible pop-ups wins, then Featured offer and the stored order. Device visibility is respected.
3. Save draft; in **Preview & Publishing**, preview the homepage with desktop/mobile and the applicable Colombo time. The authenticated preview shows the pop-up without consuming the shopper cap. Reload the preview to see it again. A manually entered preview URL cannot show private draft content.
4. Review and publish using the normal authorised Storefront process. The pop-up appears only on the homepage, after a short delay and only if the visitor has not started interacting or opened another dialog. It is dismissed using **Close**, Escape, an outside click or Shop now; it never covers cart, checkout or account. Only one pop-up per browser per Colombo calendar day is shown; blocked persistent storage falls back to session or tab memory. This uses one local day value, not a customer identity or server tracking. Existing campaigns remain unchanged until separately enabled and published.
5. To stop the pop-up without stopping the discount or inline offer, switch **Show as pop-up** off, save and publish. A new campaign will not override a shopper's same-day frequency cap. For testing, use a fresh private browser window, not a query parameter or customer storage reset. If not visible, check Enabled, dates, linked promotion validity, homepage route, device visibility, priority, published state, and whether a pop-up already showed today. No sign-in or payment is necessary to see the pop-up.

The full artwork is contained within a bounded responsive dialog; use alternative text and editable description for essential information. Review long copy on mobile.

### Schedule a flash sale

[See an isolated 20% test sale with an actual countdown and stock](storefront-centre/flash.png)

In **Flash Sales → New flash sale**, enter the title and terms. Under **Promotion & eligibility**, link a **Percentage** or **Fixed amount per item** discount for specific products or categories. Both **Start** and **End** must match the promotion. Choose the display locations, enable the sale and publish the reviewed draft before the start.

For a 09:00–12:00 sale in Colombo, check the preview at 08:59, 09:00 and 12:00. The sale should be absent, visible, then absent again. A sale’s dates control its visibility within published content. **Schedule publication** controls when the entire draft goes live.

## Publish an announcement

In **Announcement Bar → New announcement**, enter a **Title** and **Message**. Choose **Style**, **Audience** and **Display locations**. Use **All pages** for a store-wide notice. A countdown needs an **End**. A displayed **Coupon code** needs a separate promotion to work.

Check **Sticky bar**, **Show on desktop** and **Show on mobile**. Set **Dismiss for (hours)** to zero to keep the notice visible. Enable, save, preview and publish. Check the selected pages as the intended audience and make sure the notice leaves navigation usable on a phone.

## Change theme colours

In **Theme & Appearance**, choose **New theme**, edit an existing theme or use its row menu to **Save as new theme**. In **Brand colours**, choose colours or enter six-digit hex values. Adjust any pairs below 4.5:1 under **Colour contrast** and check buttons, links and body text in **Live draft preview**.

**Show this theme regardless of schedule** affects only the preview. Turn it off to check the actual schedule. Enable the theme and save. Give overlapping standalone themes different priorities. **Reset design** resets the design being edited and keeps its name and dates. **Restore original** pauses all custom themes, including seasonal themes, in the draft. Publish after review to apply either change publicly.

### Manage a seasonal campaign

1. In **Seasonal Campaigns**, check **Enable seasonal campaigns and effects**. Choose **New seasonal campaign** and set the dates, **Preset**, **Theme** and **Decorative effect**. Selecting a theme reserves it for seasonal use. Choose **Keep active theme** to retain the usual colours. Use **Animate decorations** to control movement.
2. In **Campaign content**, link the banners, offers or other items that belong to the season. Enable both the campaign and its items. Linked content appears only while both date ranges are active.
3. Give overlapping campaigns different priorities. The highest active priority wins. Preview the start and end, including what takes over afterwards. Save and publish before the campaign starts.

When seasonal effects are enabled, the existing festive calendar applies outside configured campaigns. To stop all seasonal campaigns and effects, turn off the switch and publish the reviewed draft.

## Preview and publish

![Preview and Publishing with source, device and Colombo time controls](storefront-centre/preview.png)

1. Open **Preview & Publishing**. Set **Preview source** to **Current draft**. Compare it with **Published content** and, if present, **Scheduled publication**.
2. Check **Desktop**, **Tablet** and **Mobile**. Use **Simulate time in Colombo** for the start and end of each change. Choose **Now** to reset. All scheduling uses Sri Lanka time (UTC+05:30).
3. Check text contrast, banner crops, navigation, button destinations and section order. On mobile, check that the announcement, hero and controls fit without covering one another.

![Phone view of the storefront showing the mobile banner and navigation](storefront-centre/phone.png)

Return to **Current draft**, review all changes and enter a **Change note** so the team can find this release later. Changing the preview source never changes what gets published.

| Goal | Action | Check |
| --- | --- | --- |
| Go live now | Confirm **Publish now**. This includes unsaved edits. | Compare **Published content** with the intended release. |
| Go live later | Set **Publication time in Colombo** and confirm **Schedule publication**. This also includes unsaved edits. | Check **Scheduled publication**. Later draft edits are excluded. |
| Replace a queued release | Save or discard unsaved edits, then **Cancel publication**. Review and schedule again or publish now. | Cancellation leaves the saved draft and current storefront intact. Only one publication can be queued. |

## Undo a change

- **One item** — Disable or **Archive** it, then save, preview and publish. To bring it back, filter by **Archived**, choose **Restore paused**, enable it and review before publishing again.
- **An earlier version** — Save or discard unsaved edits. In **Activity History**, search by revision, user, action or note. Choose **View changes**, compare **Draft changes** and **Published changes**, then confirm **Restore draft** on the earlier revision. This replaces the shared draft only. Check any queued publication, cancel it if needed, then preview and publish the restored draft to change the public site.
- **The original NEWSIS storefront** — In **Preview & Publishing**, save or discard unsaved edits, then confirm **Unpublish**. This restores the original storefront and cancels any pending publication. The saved draft remains available. Check **Published content** afterwards.

[Return to the NEWSIS user guide](release-notes/user-guide/README.md)
