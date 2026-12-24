import { CACHE, PRIVATE_PATH } from "@/lib/seo/config"
import { renderProductMarkdown } from "@/lib/utils/product-markdown"
import { createMiddleware, createStart } from "@tanstack/react-start"

const PRODUCT_PATH = /^\/([a-z]{2})\/products\/([^/.]+)\/?$/

const agentDiscoveryMiddleware = createMiddleware().server(async ({ next, request }) => {
  const { pathname } = new URL(request.url)
  if (request.method === "GET") {
    const productMatch = pathname.match(PRODUCT_PATH)
    if (productMatch && request.headers.get("accept")?.includes("text/markdown")) {
      return renderProductMarkdown(request, productMatch[1], productMatch[2])
    }
  }

  const result = await next()
  const { headers, status } = result.response
  if (PRIVATE_PATH.test(pathname)) {
    headers.set("X-Robots-Tag", "noindex, nofollow")
    headers.set("Cache-Control", CACHE.none)
  }
  if (headers.get("content-type")?.includes("text/html")) {
    headers.append("Link", '</.well-known/ucp>; rel="ucp"')
    // An outage or a missing page must not outlive its cause in any cache.
    if (status >= 400) headers.set("Cache-Control", CACHE.none)
  }
  return result
})

export const startInstance = createStart(() => ({
  requestMiddleware: [agentDiscoveryMiddleware],
}))
