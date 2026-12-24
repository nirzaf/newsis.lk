# Performance

Measured on 24 December 2026 with Lighthouse 13.9.1, its default simulated slow phone, and Google Tag Manager blocked. Each figure is the median of three runs. These are lab results. No field data was available.

## Same computer, same live catalogue

Both builds ran locally without compression, so they compare the code and not the hosting.

| Page | Build | Score | First paint | Main content (LCP) | Layout shift | Downloaded |
| --- | --- | --- | --- | --- | --- | --- |
| Homepage | Before | 70 | 2.8 s | 9.3 s | 0 | 4,918 KB |
| Homepage | After | 73 | 2.0 s | 9.4 s | 0 | 4,224 KB |
| Hair care | Before | 71 | 2.7 s | 7.9 s | 0 | 2,926 KB |
| Hair care | After | 93 | 2.1 s | 2.9 s | 0 | 2,245 KB |
| Shaving Gel Earth | Before | 87 | 2.6 s | 3.5 s | 0 | 2,588 KB |
| Shaving Gel Earth | After | 91 | 2.0 s | 3.3 s | 0 | 1,870 KB |

Accessibility was 98 on Hair care and 100 on the others. Best practices and SEO were 100 everywhere. Total blocking time was 0. None of these changed.

## The live shop before release

| Page | Score | First paint | Main content (LCP) | Layout shift | Server response |
| --- | --- | --- | --- | --- | --- |
| Homepage | 89 | 2.0 s | 3.3 s | 0 | 1.2 s |
| Hair care | 54 | 2.1 s | 5.8 s | 0.55 | 0.9 s |
| Shaving Gel Earth | 92 | 2.1 s | 2.9 s | 0.002 | 0.8 s |

The layout shift on Hair care happened when products replaced the loading message. Measure these pages again after release. Do not compare them with the local table.

## Page size

Size of the HTML after gzip. The list pages grew because they now contain the products. The browser no longer makes a second request for them.

| Page | Before | After | Product links before | Product links after |
| --- | --- | --- | --- | --- |
| Homepage | 9.8 KB | 9.7 KB | 8 | 8 |
| Shop | 5.5 KB | 14.1 KB | 0 | 20 |
| Hair care | 5.6 KB | 10.5 KB | 0 | 11 |
| Shaving Gel Earth | 9.8 KB | 11.6 KB | 0 | 4 |
| Grooming Tips | 7.1 KB | 8.3 KB | 0 | 5 |

## Targets

| Target | Result |
| --- | --- |
| Lighthouse SEO 95, accessibility 95, best practices 95 | Met in the lab |
| Layout shift 0.1 | Met in the lab |
| Performance 90 | Met on Hair care and the product page. Not met on the homepage. |
| LCP 2.5 s | Not met in the lab. Closest is Hair care at 2.9 s. |
| Server response 800 ms | Not met on the live homepage and Hair care before release. Measure again after release. |
| INP 200 ms | Not measured. It needs real visits. |

## What changed the results

- Products are in the first response, and the first photos load early.
- Web fonts are requested together with the stylesheet. Before, the stylesheet had to arrive first.
- The site icon is 7 KB. It was a 738 KB image.
- Cards request only the fields they show, which makes the catalogue response about a third smaller.

## What limits the rest

- **Homepage LCP** is the hero video. The hero was to stay unchanged, so it was not touched.
- **Product photos** are 100 to 190 KB each and larger than they are shown. Smaller versions need an image service or generated sizes on upload.
- **One script file** of 727 KB before compression holds the whole shop. Splitting it by page is a separate change.
- **Fonts** still come from Google. Hosting them with the shop would remove two connections.
- **Server response** depends on uncached HTML. See the [edge cache option](caching-and-invalidation.md#option-for-later).
