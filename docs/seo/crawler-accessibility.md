# Crawler access

## robots.txt

The storefront serves the rules below. Cloudflare adds its managed rules for AI training above them.

```text
User-agent: *
Allow: /
Disallow: /buy/
Disallow: /*/cart/add
Disallow: /*/cart/resume/

Sitemap: https://newsis.lk/sitemap.xml
```

The three blocked paths create or change a cart. Cart, checkout, account and search pages are not blocked, because a crawler must open a page to see that it is `noindex`. `/commerce/` is not blocked, because Google needs it to run the page. `robots.txt` is not a security control. Access to accounts and orders is enforced by Medusa.

## Access by crawler

Checked on 24 December 2026 by sending each name as the user agent from an ordinary connection. That shows how the rules treat the name. It does not prove how Cloudflare treats the real crawler, which it recognises by address.

| Crawler | Purpose | Pages | robots.txt |
| --- | --- | --- | --- |
| Googlebot, bingbot | Search | 200 | Allowed |
| OAI-SearchBot, ChatGPT-User | ChatGPT search and user requests | 200 | Allowed |
| PerplexityBot, Claude-SearchBot | Search | 200 | Allowed |
| GPTBot | Model training | 403 | Blocked by the existing Cloudflare policy |
| ClaudeBot, CCBot, Google-Extended, Applebot-Extended, Bytespider, Amazonbot | Model training | Not tested | Blocked by the existing Cloudflare policy |

The training policy is a business decision and was left as it was. No firewall or rate limit was changed, and no code gives a crawler different content or extra access.

## Confirm the real crawlers

This needs access to the Cloudflare account:

1. Open **Security → Bots** and the AI crawler report. Look for verified Googlebot, bingbot, OAI-SearchBot and PerplexityBot requests.
2. Look for 403, 429 or challenge results on those crawlers.
3. If a search crawler is blocked, change the rule for that verified crawler only.
