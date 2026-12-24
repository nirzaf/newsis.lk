import { CACHE } from "@/lib/seo/config"

/** Serves a generated text file. When its data cannot be read, say so instead of publishing a partial file. */
export async function textFile(contentType: string, render: () => Promise<string>) {
  try {
    return new Response(await render(), {
      headers: { "Content-Type": `${contentType}; charset=utf-8`, "Cache-Control": CACHE.discovery },
    })
  } catch (error) {
    console.error("Discovery file failed:", error instanceof Error ? error.message : error)
    return new Response("Temporarily unavailable\n", {
      status: 503,
      headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": CACHE.none, "Retry-After": "120" },
    })
  }
}
